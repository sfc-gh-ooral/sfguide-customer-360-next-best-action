import Link from 'next/link';
import { PageHeader } from '@/components/Shell';

export default function NotFound() {
  return (
    <>
      <PageHeader eyebrow="Not found" title="That page isn't in this file">
        The link may be out of date. Every household is reachable from the household list.
      </PageHeader>
      <div className="flex flex-wrap gap-2">
        <Link href="/" className="btn btn-primary">Portfolio</Link>
        <Link href="/households" className="btn">Find a household</Link>
      </div>
    </>
  );
}
