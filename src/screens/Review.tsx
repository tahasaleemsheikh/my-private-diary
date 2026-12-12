import { TopBar } from '../components/ui';

/** Placeholder: filled in by the weekly review work. */
export default function Review(_props: { query: URLSearchParams }) {
  return (
    <div className="screen">
      <TopBar title="Weekly review" back="/insights" />
    </div>
  );
}
