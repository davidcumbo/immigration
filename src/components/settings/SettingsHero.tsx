import React from 'react';
import './settings.css';

type Icon = React.ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;

/**
 * The head of a Settings screen (the owner, 2026-11-06, on the Panfilo.ai page: "cada página das
 * definições deve ter o título organizado assim com um ícone"): the screen's icon in a round mark, its
 * name, and one line on what the screen is for. `children` sits under the line (a product's Continue).
 */
export function SettingsHero({ icon: HeroIcon, title, lead, children }: { icon: Icon; title: string; lead?: string; children?: React.ReactNode }) {
  return (
    <div className="settings-hero">
      <span className="settings-hero-mark" aria-hidden="true"><HeroIcon size={40} /></span>
      <h2 className="settings-hero-title">{title}</h2>
      {lead && <p className="settings-hero-lead">{lead}</p>}
      {children}
    </div>
  );
}
