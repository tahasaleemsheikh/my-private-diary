// Builds the Android app: a Trusted Web Activity (TWA) that opens the published web app
// full screen, like a native app. Produces:
//   build/my-private-diary.apk  - signed APK people can download and install directly
//   build/my-private-diary.aab  - signed bundle for the Google Play Store
//   build/assetlinks.json       - proves the site and the app belong together (hides the URL bar)
//
// Needs JDK 17 and the Android SDK (command-line tools). By default they are looked for in
// %USERPROFILE%/.diary-build/{jdk,android-sdk}; override with DIARY_BUILD_TOOLS.
//
// The signing key is kept OUTSIDE the repo, in <tools>/signing/. Keep a backup of that folder:
// every update of the app must be signed with the same key.
//
// Usage: npm run build            (from this folder)
//   SITE_URL=https://example.com/app/ npm run build   to build for another address.

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AndroidSdkTools,
  Config,
  ConsoleLog,
  DigitalAssetLinks,
  JdkHelper,
  KeyTool,
  TwaGenerator,
  TwaManifest,
} from '@bubblewrap/core';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const log = new ConsoleLog('android');

const SITE_URL = process.env.SITE_URL ?? 'https://tahasaleemsheikh.github.io/my-private-diary/';
const PACKAGE_ID = process.env.PACKAGE_ID ?? 'io.github.tahasaleemsheikh.privatediary';
const KEY_ALIAS = 'diary';

const tools = process.env.DIARY_BUILD_TOOLS ?? join(homedir(), '.diary-build');
const jdkPath = join(tools, 'jdk');
const sdkPath = join(tools, 'android-sdk');
const signingDir = join(tools, 'signing');
const keystorePath = join(signingDir, 'my-private-diary.keystore');
const passwordFile = join(signingDir, 'keystore-password.txt');

// Bubblewrap runs `keytool`, `java` and Gradle by name: put this JDK first on the PATH.
process.env.JAVA_HOME = jdkPath;
for (const key of Object.keys(process.env).filter((k) => k.toUpperCase() === 'PATH')) {
  process.env[key] = join(jdkPath, 'bin') + (process.platform === 'win32' ? ';' : ':') + process.env[key];
}

const buildDir = join(here, 'build');
const projectDir = join(buildDir, 'project');

// Version comes from the web app's package.json: 1.2.3 -> name "1.2.3", code 10203.
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const [maj, min, pat] = version.split('.').map(Number);
const versionCode = maj * 10000 + min * 100 + pat;

function sdkmanager(...args) {
  const bat = join(sdkPath, 'cmdline-tools', 'latest', 'bin', 'sdkmanager.bat');
  execFileSync('cmd.exe', ['/c', bat, `--sdk_root=${sdkPath}`, ...args], {
    env: { ...process.env, JAVA_HOME: jdkPath },
    input: 'y\n'.repeat(50), // accept the SDK licences
    stdio: ['pipe', 'ignore', 'inherit'],
  });
}

async function main() {
  if (!existsSync(join(jdkPath, 'release'))) throw new Error(`JDK 17 not found at ${jdkPath}`);
  if (!existsSync(join(sdkPath, 'cmdline-tools'))) throw new Error(`Android SDK not found at ${sdkPath}`);

  const config = new Config(jdkPath, sdkPath);
  const jdk = new JdkHelper(process, config);
  const sdk = new AndroidSdkTools(process, config, jdk, log);

  if (!existsSync(join(sdkPath, 'build-tools', '36.1.0'))) {
    log.info('Installing Android build tools and platform (first run only)…');
    sdkmanager('--licenses');
    sdkmanager('build-tools;36.1.0', 'platforms;android-36', 'platform-tools');
  }

  // Signing key: created once, then reused for every build.
  mkdirSync(signingDir, { recursive: true });
  if (!existsSync(passwordFile)) writeFileSync(passwordFile, randomBytes(18).toString('base64url') + '\n');
  const password = (process.env.KEYSTORE_PASSWORD ?? readFileSync(passwordFile, 'utf8')).trim();
  const keyOpts = { path: keystorePath, alias: KEY_ALIAS, password, keypassword: password };
  const keytool = new KeyTool(jdk, log);
  if (!existsSync(keystorePath)) {
    log.info('Creating the signing key (first run only)…');
    await keytool.createSigningKey({
      ...keyOpts,
      fullName: 'My Private Diary',
      organizationalUnit: 'Apps',
      organization: 'My Private Diary',
      country: 'PK',
    });
  }

  // App description, read from the live web manifest (name, colours, icons, shortcuts, share target).
  log.info(`Reading ${SITE_URL}manifest.webmanifest`);
  const twa = await TwaManifest.fromWebManifest(new URL('manifest.webmanifest', SITE_URL).toString());
  twa.packageId = PACKAGE_ID;
  twa.name = 'My Private Diary';
  twa.launcherName = 'Diary';
  twa.appVersionName = version;
  twa.appVersionCode = versionCode;
  twa.signingKey = { path: keystorePath, alias: KEY_ALIAS };
  twa.enableNotifications = true; // daily writing reminders
  twa.fallbackType = 'customtabs';
  twa.generatorApp = 'my-private-diary/android/build-apk.mjs';
  const problem = twa.validate();
  if (problem) throw new Error(problem);

  rmSync(projectDir, { recursive: true, force: true });
  mkdirSync(projectDir, { recursive: true });
  await new TwaGenerator().createTwaProject(projectDir, twa, log);
  await twa.saveToFile(join(buildDir, 'twa-manifest.json'));

  log.info('Building with Gradle (the first run downloads Gradle, so it takes a while)…');
  // Run the project's Gradle wrapper by full path (Windows may not search the current folder).
  const gradlew = join(projectDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
  const gradle = (...tasks) =>
    process.platform === 'win32'
      ? execFileSync('cmd.exe', ['/c', gradlew, ...tasks], { cwd: projectDir, env: sdk.getEnv(), stdio: 'inherit' })
      : execFileSync(gradlew, tasks, { cwd: projectDir, env: sdk.getEnv(), stdio: 'inherit' });
  gradle('assembleRelease', 'bundleRelease', '--stacktrace', '--no-daemon'); // no daemon: it would lock the project folder for the next build

  const unsigned = join(projectDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk');
  const aligned = join(buildDir, 'app-release-aligned.apk');
  const apk = join(buildDir, 'my-private-diary.apk');
  // Align and sign with the tools directly: Bubblewrap's helpers don't quote paths, which breaks when the
  // project folder has spaces. The password goes in through an environment variable, never the command line.
  const buildTools = join(sdkPath, 'build-tools', '36.1.0');
  const java = join(jdkPath, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  const signEnv = { ...process.env, DIARY_KS_PASS: password };
  const run = (cmd, args) => execFileSync(cmd, args, { env: signEnv, stdio: ['ignore', 'ignore', 'inherit'] });
  rmSync(aligned, { force: true });
  run(join(buildTools, process.platform === 'win32' ? 'zipalign.exe' : 'zipalign'), ['-f', '-p', '4', unsigned, aligned]);
  run(java, [
    '-jar', join(buildTools, 'lib', 'apksigner.jar'), 'sign',
    '--ks', keystorePath, '--ks-key-alias', KEY_ALIAS,
    '--ks-pass', 'env:DIARY_KS_PASS', '--key-pass', 'env:DIARY_KS_PASS',
    '--out', apk, aligned,
  ]);
  run(java, ['-jar', join(buildTools, 'lib', 'apksigner.jar'), 'verify', apk]);
  rmSync(aligned, { force: true });
  rmSync(`${apk}.idsig`, { force: true });

  const bundle = join(projectDir, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
  const aab = join(buildDir, 'my-private-diary.aab');
  run(join(jdkPath, 'bin', process.platform === 'win32' ? 'jarsigner.exe' : 'jarsigner'), [
    '-keystore', keystorePath, '-storepass:env', 'DIARY_KS_PASS', '-keypass:env', 'DIARY_KS_PASS',
    '-sigalg', 'SHA256withRSA', '-digestalg', 'SHA-256', '-signedjar', aab, bundle, KEY_ALIAS,
  ]);

  const info = await keytool.keyInfo(keyOpts);
  const sha256 = info.fingerprints.get('SHA256');
  writeFileSync(join(buildDir, 'assetlinks.json'), DigitalAssetLinks.generateAssetLinks(PACKAGE_ID, sha256) + '\n');

  // The site offers the APK for download.
  const publicDl = join(root, 'public', 'download');
  mkdirSync(publicDl, { recursive: true });
  copyFileSync(apk, join(publicDl, 'my-private-diary.apk'));

  log.info(`Done. Version ${version} (${versionCode})`);
  log.info(`APK: ${apk}`);
  log.info(`AAB: ${aab}`);
  log.info(`Key fingerprint (SHA-256): ${sha256}`);
}

main().catch((err) => {
  // Tool errors echo the command line, which contains the keystore password: never print it.
  let text = String(err?.stack ?? err);
  if (existsSync(passwordFile)) text = text.replaceAll(readFileSync(passwordFile, 'utf8').trim(), '***');
  if (process.env.KEYSTORE_PASSWORD) text = text.replaceAll(process.env.KEYSTORE_PASSWORD, '***');
  console.error(text);
  process.exit(1);
});
