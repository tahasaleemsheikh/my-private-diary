import { TopBar } from '../components/ui';

/** Placeholder: filled in by the day page work. */
export default function DayView(_props: { date: string | null }) {
  return (
    <div className="screen">
      <TopBar title="Day" back="/journal" />
    </div>
  );
}
