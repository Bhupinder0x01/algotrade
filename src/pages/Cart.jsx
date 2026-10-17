import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import CoinIcon from '../components/CoinIcon';
import {
  selectCartItems,
  selectCartCount,
  selectCartTotalInr,
  increaseQuantity,
  decreaseQuantity,
  removeFromCart,
  clearCart,
} from '../store/cartSlice';
import { useAuth } from '../context/AuthContext';
import { formatINR, usdToInrExact } from '../utils/currency';

export default function Cart() {
  const { coins } = useOutletContext(); // live prices from the dashboard layout
  const { user } = useAuth();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const items = useSelector(selectCartItems);
  const count = useSelector(selectCartCount);
  const totalInr = useSelector(selectCartTotalInr);
  const balance = user?.inrBalance ?? 0;
  const shortfall = Math.max(0, totalInr - balance);

  // Empty cart message
  if (items.length === 0) {
    return (
      <>
        <div className="dashboard-section-head">
          <h2>Cart</h2>
        </div>
        <div className="table-status fade-in">
          <p>Your cart is empty.</p>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('/dashboard/market')}>
            Browse the market
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="dashboard-section-head">
        <h2>Cart &mdash; {count} {count === 1 ? 'item' : 'items'}</h2>
        <button className="link-accent" style={{ background: 'none' }} onClick={() => dispatch(clearCart())}>
          Clear cart
        </button>
      </div>

      <section className="cart-layout">
        <div className="dashboard-card fade-in">
          {items.map((item) => {
            // use the live price if we have it, else the price saved when it was added
            const livePrice = coins.find((c) => c.id === item.id)?.price ?? item.price;
            const lineTotal = item.unitInr * item.quantity;
            const coinAmount = lineTotal / usdToInrExact(livePrice);
            return (
              <div className="market-asset-row cart-row" key={item.lineId}>
                <Link to={`/dashboard/asset/${item.id}`} className="market-asset-link">
                  <CoinIcon coin={item} size={38} />
                  <div className="market-asset-info">
                    <div className="market-asset-name">{item.name}</div>
                    <div className="market-asset-category mono">
                      ≈ {coinAmount.toLocaleString(undefined, { maximumFractionDigits: 8 })} {item.symbol}
                    </div>
                  </div>
                </Link>

                <div className="qty-stepper">
                  <button
                    type="button"
                    aria-label={`Decrease ${item.name}`}
                    onClick={() => dispatch(decreaseQuantity(item.lineId))}
                    disabled={item.quantity <= 1}
                  >
                    −
                  </button>
                  <span className="mono">{item.quantity}</span>
                  <button type="button" aria-label={`Increase ${item.name}`} onClick={() => dispatch(increaseQuantity(item.lineId))}>
                    +
                  </button>
                </div>

                <div className="market-asset-meta">
                  <div className="market-asset-price mono">{formatINR(lineTotal)}</div>
                  <div className="market-asset-category mono">{formatINR(item.unitInr)} × {item.quantity}</div>
                </div>

                <button className="btn btn-ghost btn-sm" onClick={() => dispatch(removeFromCart(item.lineId))}>
                  Remove
                </button>
              </div>
            );
          })}
        </div>

        <div className="dashboard-card fade-in cart-summary">
          <span className="dashboard-card-label">Order total</span>
          <div className="balance-hero-value mono">{formatINR(totalInr)}</div>
          <div className="asset-stat-row">
            <span>Items</span>
            <span className="mono">{count}</span>
          </div>
          <div className="asset-stat-row">
            <span>Wallet balance</span>
            <span className="mono">{formatINR(balance)}</span>
          </div>
          {shortfall > 0 && (
            <p className="field-error" style={{ margin: '12px 0 0' }}>
              You need {formatINR(shortfall)} more.{' '}
              <Link to="/dashboard/upi" className="link-accent">
                Add money
              </Link>
            </p>
          )}
          <button className="btn btn-primary btn-block" onClick={() => navigate('/dashboard/checkout')}>
            Proceed to checkout
          </button>
        </div>
      </section>
    </>
  );
}
