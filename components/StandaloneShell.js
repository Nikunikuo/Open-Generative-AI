'use client';

import { useState, useEffect } from 'react';
import { ImageStudio } from 'studio';

export default function StandaloneShell() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) {
    return (
      <div style={{ minHeight: '100vh', background: '#050505', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ color: '#d9ff00', fontSize: 28, animation: 'spin 1s linear infinite' }}>◌</div>
      </div>
    );
  }

  return <ImageStudio />;
}
