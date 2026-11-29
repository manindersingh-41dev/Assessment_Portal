import React, { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import LoadingSpinner from '../components/LoadingSpinner.jsx';

const CodingLayout = () => {
  return (
    <div className="min-h-dvh min-w-0 bg-slate-950 text-slate-100 lg:h-dvh lg:min-h-0 lg:overflow-hidden">
      <main className="min-w-0 lg:h-full lg:min-h-0">
        <Suspense fallback={<div className="flex min-h-dvh items-center justify-center"><LoadingSpinner size="lg" label="Loading assessment…" /></div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
};

export default CodingLayout;
