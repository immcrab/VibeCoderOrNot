'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Report, Spinner } from '../../components';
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

  if (error) return <p className="text-red-400">Error: {error}</p>;
  if (!report) return <Spinner text={`Fetching and analyzing ${repo}… this can take up to a minute.`} />;
  return <Report report={report} />;
}

export default function Page() {
  return (
    <Suspense>
      <RepoPage />
    </Suspense>
  );
}
