'use client';
import React from 'react';

export default function StatsPanel() {
  return (
    <div style={{ background: '#071218', padding: 12, borderRadius: 6 }}>
      <h3 style={{ margin: 0 }}>Player Stats</h3>
      <div style={{ marginTop: 8, fontSize: 13, color: '#9ca3af' }}>
        This panel can be wired to interpreter variables via RSTAT hook.
      </div>
    </div>
  );
}
