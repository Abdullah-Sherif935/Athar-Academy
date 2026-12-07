import { Star } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import './reviews.css';

export interface StarRatingProps {
  value: number;
  max?: number;
  readOnly?: boolean;
  onChange?: (rating: number) => void;
  size?: 'sm' | 'md' | 'lg';
  showValue?: boolean;
  count?: number;
  locale?: 'ar' | 'en';
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

const SIZE_PX: Record<'sm' | 'md' | 'lg', number> = {
  sm: 14,
  md: 18,
  lg: 24,
};

const GOLD_COLOR = '#F59E0B';

export function StarRating({
  value,
  max = 5,
  readOnly,
  onChange,
  size = 'md',
  showValue = false,
  count,
  locale = 'ar',
  ariaLabel,
  disabled = false,
  className = '',
}: StarRatingProps) {
  const isReadOnly = readOnly ?? !onChange;
  const [hoverValue, setHoverValue] = useState<number | null>(null);
  const clampedValue = Math.max(0, Math.min(max, Number.isFinite(value) ? value : 0));
  const displayValue = !isReadOnly && hoverValue !== null ? hoverValue : clampedValue;
  const iconSize = SIZE_PX[size];
  const isAr = locale === 'ar';

  const groupLabel =
    ariaLabel ??
    (isAr
      ? `التقييم ${clampedValue.toFixed(1)} من ${max} نجوم`
      : `Rating ${clampedValue.toFixed(1)} out of ${max} stars`);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, starIndex: number) => {
    if (isReadOnly || disabled || !onChange) return;
    const isRtl = isAr;
    let next: number | null = null;

    if (event.key === 'ArrowRight') {
      next = isRtl ? Math.max(1, starIndex - 1) : Math.min(max, starIndex + 1);
    } else if (event.key === 'ArrowLeft') {
      next = isRtl ? Math.min(max, starIndex + 1) : Math.max(1, starIndex - 1);
    } else if (event.key === 'ArrowUp') {
      next = Math.min(max, starIndex + 1);
    } else if (event.key === 'ArrowDown') {
      next = Math.max(1, starIndex - 1);
    } else if (event.key === 'Home') {
      next = 1;
    } else if (event.key === 'End') {
      next = max;
    }

    if (next !== null) {
      event.preventDefault();
      onChange(next);
    }
  };

  return (
    <div
      className={`star-rating star-rating--${size} ${className}`.trim()}
      role={isReadOnly ? 'img' : 'radiogroup'}
      aria-label={groupLabel}
    >
      <div
        className="star-rating__stars"
        onMouseLeave={() => {
          if (!isReadOnly) setHoverValue(null);
        }}
      >
        {Array.from({ length: max }, (_, idx) => {
          const starNum = idx + 1;
          const fillFraction = Math.max(0, Math.min(1, displayValue - idx));
          const fillPercent = Math.round(fillFraction * 100);

          if (isReadOnly) {
            return (
              <span
                key={starNum}
                className="star-rating__star-wrap"
                style={{ width: iconSize, height: iconSize }}
                aria-hidden="true"
              >
                <Star
                  size={iconSize}
                  strokeWidth={1.75}
                  style={{ color: 'var(--border)', fill: 'var(--surface-subtle)' }}
                />
                {fillPercent > 0 ? (
                  <span
                    className="star-rating__star-fill"
                    style={{ width: `${fillPercent}%` }}
                  >
                    <Star
                      size={iconSize}
                      strokeWidth={1.75}
                      style={{
                        color: GOLD_COLOR,
                        fill: GOLD_COLOR,
                        flexShrink: 0,
                      }}
                    />
                  </span>
                ) : null}
              </span>
            );
          }

          const isFilled = starNum <= displayValue;
          const isChecked = Math.round(clampedValue) === starNum;
          const starLabel = isAr
            ? starNum === 1
              ? 'نجمة واحدة من 5'
              : starNum === 2
                ? 'نجمتان من 5'
                : `${starNum} نجوم من ${max}`
            : `${starNum} ${starNum === 1 ? 'star' : 'stars'} out of ${max}`;

          return (
            <button
              key={starNum}
              type="button"
              role="radio"
              aria-checked={isChecked}
              aria-label={starLabel}
              disabled={disabled}
              className="star-rating__star-btn"
              onMouseEnter={() => setHoverValue(starNum)}
              onFocus={() => setHoverValue(starNum)}
              onBlur={() => setHoverValue(null)}
              onClick={() => onChange?.(starNum)}
              onKeyDown={(e) => handleKeyDown(e, starNum)}
            >
              <Star
                size={iconSize}
                strokeWidth={1.75}
                style={{
                  color: isFilled ? GOLD_COLOR : 'var(--neutral-gray)',
                  fill: isFilled ? GOLD_COLOR : 'transparent',
                  transition: 'color 120ms ease, fill 120ms ease',
                }}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>

      {showValue ? (
        <span className="star-rating__value ltr-inline">{clampedValue.toFixed(1)}</span>
      ) : null}

      {typeof count === 'number' ? (
        <span className="star-rating__count ltr-inline">({count})</span>
      ) : null}
    </div>
  );
}
