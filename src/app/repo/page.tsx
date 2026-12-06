'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Report, ScanSteps } from '../../components';
import { analyzeRepo, type RepoReport } from '../../lib/api';

function RepoPage() {
  const repo = useSearchParams().get('r') ?? '';
  const [report, setReport] = useState<RepoReport | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!repo) return setError('No repository given.');
    setReport(null);
    setError('');
    analyzeRepo(repo).then(setReport, (err: Error) => setError(err.message));
  }, [repo]);

  if (error) return <div className="card border-red-900/60 p-6 text-red-400">Could not analyze {repo}: {error}</div>;
  if (!report) return <ScanSteps target={repo} />;
  return <Report report={report} />;
}

export default function Page() {
  return (
    <Suspense>
      <RepoPage />
    </Suspense>
  );
}
