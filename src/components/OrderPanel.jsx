import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CoinIcon from './CoinIcon';
import FormInput from './FormInput';
import { formatINR, usdToInrExact, MIN_ORDER_INR } from '../utils/currency';

const floor2 = (n) => Math.floor(n * 100) / 100;

const PRESETS = [500, 1000, 5000, 10000];
const PERCENTS = [25, 50, 75, 100];

const COPY = {
  buy: { title: 'Buy', submit: 'Buy now' },
  sell: { title: 'Sell', submit: 'Sell now' },
  cart: { title: 'Add to cart', submit: 'Add to cart' },
};

export default function OrderPanel({ coin, mode, balance, held = 0, onSubmit, onClose }) {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const inrPrice = usdToInrExact(coin.price);
  const maxAmount = mode === 'sell' ? floor2(held * inrPrice) : mode === 'buy' ? floor2(balance) : null;
  const value = Number(amount);
  const estimatedCoins = value > 0 ? value / inrPrice : 0;
  const copy = COPY[mode];

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function validate() {
    if (!amount || Number.isNaN(value)) return 'Enter an amount.';
    if (value < MIN_ORDER_INR) return `Minimum order is ${formatINR(MIN_ORDER_INR)}.`;
    if (mode === 'buy' && value > balance) return 'Not enough balance. Add money first.';
    if (mode === 'sell' && value > held * inrPrice) return 'You do not hold that much of this coin.';
    return '';
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const problem = validate();
    setError(problem);
    if (problem) return;

    setSubmitting(true);
    try {
      await onSubmit(value);
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
      setSubmitting(false);
    }
  }

  function pickPercent(p) {
    setError('');
    setAmount(String(p === 100 ? maxAmount : Math.floor((maxAmount * p) / 100)));
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={`${copy.title} ${coin.name}`}>
      <form className="dashboard-card order-panel" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit} noValidate>
        <div className="order-panel-head">
          <CoinIcon coin={coin} size={36} />
          <div>
            <div className="order-panel-title">
              {copy.title} {coin.name}
            </div>
            <div className="order-panel-sub mono">
              1 {coin.symbol} = {formatINR(inrPrice)}
            </div>
          </div>
          <button type="button" className="order-panel-close" aria-label="Close" onClick={onClose}>
            &times;
          </button>
        </div>

        {mode !== 'cart' && (
          <div className="asset-stat-row">
            <span>{mode === 'buy' ? 'Wallet balance' : `Your ${coin.symbol}`}</span>
            <span className="mono">
              {mode === 'buy'
                ? formatINR(balance)
                : `${held.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${coin.symbol} (${formatINR(held * inrPrice)})`}
            </span>
          </div>
        )}

        <FormInput
          label={mode === 'sell' ? 'Amount to sell (\u20B9)' : 'Amount (\u20B9)'}
          name="amount"
          type="number"
          inputMode="decimal"
          min="0"
          placeholder={`Min ${MIN_ORDER_INR}`}
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setError('');
          }}
          error={error}
          autoFocus
        />

        <div className="chip-row">
          {mode === 'sell' || mode === 'buy'
            ? PERCENTS.map((p) => (
                <button type="button" key={p} className="chip" onClick={() => pickPercent(p)} disabled={!maxAmount}>
                  {p === 100 ? 'Max' : `${p}%`}
                </button>
              ))
            : null}
          {mode !== 'sell' &&
            PRESETS.map((p) => (
              <button type="button" key={p} className="chip" onClick={() => { setAmount(String(p)); setError(''); }}>
                {'\u20B9'}{p.toLocaleString('en-IN')}
              </button>
            ))}
        </div>

        <div className="asset-stat-row">
          <span>{mode === 'sell' ? "You'll sell about" : "You'll get about"}</span>
          <span className="mono">
            {estimatedCoins.toLocaleString(undefined, { maximumFractionDigits: 8 })} {coin.symbol}
          </span>
        </div>

        {mode === 'buy' && balance < MIN_ORDER_INR && (
          <p className="field-error" style={{ margin: '10px 0 0' }}>
            Your wallet is almost empty.{' '}
            <Link to="/dashboard/upi" className="link-accent">
              Add money
            </Link>
          </p>
        )}

        <button
          type="submit"
          className={`btn btn-block ${mode === 'sell' ? 'btn-sell' : mode === 'buy' ? 'btn-buy' : 'btn-primary'}`}
          style={{ marginTop: 18 }}
          disabled={submitting}
        >
          {submitting ? (
            <>
              <span className="btn-spinner" aria-hidden="true" />
              Processing...
            </>
          ) : (
            copy.submit
          )}
        </button>
      </form>
    </div>
  );
}
