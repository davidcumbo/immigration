import React from 'react';
import { cn } from '../lib/utils';
import { COIN_SYMBOL } from '../lib/panfiloCoins';

/**
 * An amount in PanfiloCoins, with the symbol deliberately quiet.
 *
 * The number is the information; "PpC" is a unit label and should not compete
 * with it. The symbol is sized in `em` rather than a fixed step, so it stays
 * proportionally small whether it sits next to a 3xl balance or a 12px row
 * figure, and it is never bold.
 */
export function CoinAmount({
  value,
  className,
  decimals = 2,
}: {
  value: number | null | undefined;
  className?: string;
  decimals?: number;
}) {
  return (
    <span className={cn('tabular-nums', className)}>
      <span className="text-[0.55em] font-normal opacity-60 align-baseline mr-1">
        {COIN_SYMBOL}
      </span>
      {Number(value ?? 0).toFixed(decimals)}
    </span>
  );
}

export default CoinAmount;
