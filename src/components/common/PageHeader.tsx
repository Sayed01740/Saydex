import React from 'react';

/** The title block shared by every page: a two-tone display heading, one line of context, and actions. */
export const PageHeader: React.FC<{
  title: string;
  accent: string;
  description?: React.ReactNode;
  badges?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ title, accent, description, badges, actions }) => (
  <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 pt-4 sm:pt-8 pb-2">
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-4xl sm:text-5xl font-semibold leading-[1.1] text-[var(--text-primary)]">
          {title} <span className="landing-gradient">/{accent}</span>
        </h1>
        {badges}
      </div>
      {description && <p className="mt-3 text-sm sm:text-base text-[var(--text-secondary)] max-w-[65ch]">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);
