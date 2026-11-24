import { useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import FormInput from '../components/FormInput';
import { useAuth } from '../context/AuthContext';
import { selectCartItems, selectCartTotalInr, clearCart } from '../store/cartSlice';
import { placeOrder } from '../api/backend';
import { formatINR } from '../utils/currency';
import { validateName, validateEmail, validateAgreement } from '../utils/validators';

export default function Checkout() {
  const { coins, coinsLoading, refreshHoldings } = useOutletContext();
  const { user } = useAuth();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const items = useSelector(selectCartItems);
  const totalInr = useSelector(selectCartTotalInr);

  const [form, setForm] = useState({ name: user?.name ?? '', email: user?.email ?? '', agree: false });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function validateAll() {
    const next = {
      name: validateName(form.name),
      email: validateEmail(form.email),
      agree: validateAgreement(form.agree),
    };
    setErrors(next);
    return Object.values(next).every((e) => !e);
  }

  function handleChange(e) {
    const { name, value, type, checked } = e.target;
    setForm((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
    if (formError) setFormError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError('');
    if (!validateAll()) return;

    if ((user?.inrBalance ?? 0) < totalInr) {
      setFormError('Insufficient balance. Add money via UPI first.');
      return;
    }

    setSubmitting(true);
    try {
      // Whole cart in one request: the server debits the wallet and credits
      // every coin inside a single SQL transaction, so a half-completed
      // order can never exist.
      const result = await placeOrder({
        name: form.name.trim(),
        email: form.email.trim(),
        items: items.map((item) => ({
          ...item,
          // Live price if we have it, otherwise the price stored at add-to-cart time.
          price: coins.find((c) => c.id === item.id)?.price ?? item.price,
        })),
      });

      dispatch(clearCart());
      refreshHoldings();

      const order = {
        orderId: result.orderId,
        placedAt: new Date().toISOString(),
        name: form.name.trim(),
        email: form.email.trim(),
        items: result.items,
        total: result.total,
      };
      // pass the order to the next page through router state
      navigate('/dashboard/order-summary', { state: { order }, replace: true });
    } catch (err) {
      refreshHoldings();
      setFormError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (items.length === 0) {
    return (
      <>
        <div className="dashboard-section-head">
          <h2>Checkout</h2>
        </div>
        <div className="table-status fade-in">
          <p>Your cart is empty, so there is nothing to check out.</p>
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
        <h2>Checkout</h2>
        <Link to="/dashboard/cart" className="link-accent">
          &larr; Back to cart
        </Link>
      </div>

      <section className="cart-layout">
        <form className="dashboard-card fade-in" onSubmit={handleSubmit} noValidate>
          <h3 className="checkout-title">Order details</h3>

          {formError && (
            <div className="form-error-banner" role="alert">
              {formError}{' '}
              {formError.startsWith('Insufficient') && (
                <Link to="/dashboard/upi" className="link-accent">
                  Add money
                </Link>
              )}
            </div>
          )}

          <FormInput label="Full name" name="name" value={form.name} onChange={handleChange} error={errors.name} autoComplete="name" />
          <FormInput label="Email" name="email" type="email" value={form.email} onChange={handleChange} error={errors.email} autoComplete="email" />

          <label className="checkbox-field" style={{ marginBottom: 6 }}>
            <input type="checkbox" name="agree" checked={form.agree} onChange={handleChange} />
            <span>I understand crypto prices are volatile and orders settle at the live price.</span>
          </label>
          {errors.agree && <p className="field-error" style={{ marginTop: 8 }}>{errors.agree}</p>}

          <button type="submit" className="btn btn-primary btn-block" style={{ marginTop: 18 }} disabled={submitting || coinsLoading}>
            {submitting ? (
              <>
                <span className="btn-spinner" aria-hidden="true" />
                Placing order...
              </>
            ) : (
              `Pay ${formatINR(totalInr)} from wallet`
            )}
          </button>
        </form>

        <div className="dashboard-card fade-in cart-summary">
          <span className="dashboard-card-label">Order summary</span>
          {items.map((item) => (
            <div className="asset-stat-row" key={item.lineId}>
              <span>
                {item.name} ({formatINR(item.unitInr)} × {item.quantity})
              </span>
              <span className="mono">{formatINR(item.unitInr * item.quantity)}</span>
            </div>
          ))}
          <div className="asset-stat-row">
            <span>Total</span>
            <span className="mono">{formatINR(totalInr)}</span>
          </div>
          <div className="asset-stat-row">
            <span>Wallet balance</span>
            <span className="mono">{formatINR(user?.inrBalance ?? 0)}</span>
          </div>
        </div>
      </section>
    </>
  );
}
