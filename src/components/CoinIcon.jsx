import { memo } from 'react';

function CoinIcon({ coin, size = 32 }) {
  if (coin?.image) {
    return (
      <img
        src={coin.image}
        alt={`${coin?.name || coin?.symbol || 'Coin'} icon`}
        className="asset-icon"
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        style={{ width: size, height: size, borderRadius: '50%' }}
      />
    );
  }
  return (
    <div
      className="asset-symbol-badge"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden="true"
    >
      {coin?.symbol?.slice(0, 3) ?? '?'}
    </div>
  );
}

export default memo(CoinIcon);
