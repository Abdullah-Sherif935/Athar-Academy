import type { ReactNode } from 'react';
import { Badge, type BadgeProps } from '../ui';

export interface SectionHeadingProps {
  eyebrow?: string;
  eyebrowVariant?: BadgeProps['variant'];
  demoBadge?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function SectionHeading({
  eyebrow,
  eyebrowVariant = 'brand',
  title,
  description,
  action,
}: SectionHeadingProps) {
  return (
    <div className="section-heading-row">
      <div className="section-header" style={{ marginBlockEnd: 0 }}>
        {eyebrow ? (
          <div className="section-header__meta">
            <Badge variant={eyebrowVariant}>{eyebrow}</Badge>
          </div>
        ) : null}
        <h2 className="text-h1">{title}</h2>
        {description ? <p className="text-body">{description}</p> : null}
      </div>
      {action ? <div className="section-heading-row__action">{action}</div> : null}
    </div>
  );
}
