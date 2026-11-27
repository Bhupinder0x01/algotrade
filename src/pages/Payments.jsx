import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { formatINR, usdToInrExact } from '../utils/currency';
import CoinIcon from '../components/CoinIcon';
import FormInput from '../components/FormInput';
import { QrCodeIcon, ScanIcon, ShieldIcon, CheckIcon, RefreshIcon } from '../components/icons';

const VENDOR_PRESETS = [
  { id: 'v1', name: 'Starbucks Coffee', upiId: 'starbucks@hdfcbank', category: 'Food & Beverage', icon: 'S' },
  { id: 'v2', name: 'Amazon Shopping', upiId: 'amazon@apl', category: 'E-Commerce', icon: 'A' },
  { id: 'v3', name: 'Uber Rides', upiId: 'uber@icici', category: 'Transport', icon: 'U' },
  { id: 'v4', name: 'Zomato Food', upiId: 'zomato@sbi', category: 'Food Delivery', icon: 'Z' },
  { id: 'v5', name: 'Flipkart Electronics', upiId: 'flipkart@axisbank', category: 'Retail', icon: 'F' },
  { id: 'v6', name: 'Swiggy Instamart', upiId: 'swiggy@ybl', category: 'Groceries', icon: 'W' },
];

export default function Payments() {
  const { coins, holdings, refreshHoldings } = useOutletContext();
  const { user, sellCryptoUnits } = useAuth();

  const [activeTab, setActiveTab] = useState('pay'); // pay, qr, history
  const [vendorUpi, setVendorUpi] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [amountInr, setAmountInr] = useState('');
  const [selectedCrypto, setSelectedCrypto] = useState('');
  const [scanning, setScanning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successTx, setSuccessTx] = useState(null);
  const [paymentHistory, setPaymentHistory] = useState([]);

  // Auto-select first available coin with balance
  const heldCoins = coins.filter((c) => (holdings?.[c.id] ?? 0) > 0);
  const payCoin = coins.find((c) => c.id === selectedCrypto) || heldCoins[0] || coins[0];

  const inrAmount = Number(amountInr) || 0;
  const coinPriceInr = payCoin ? usdToInrExact(payCoin.price) : 1;
  const reqCryptoAmount = inrAmount > 0 ? Number((inrAmount / coinPriceInr).toFixed(8)) : 0;
  const userCoinHeld = payCoin ? holdings?.[payCoin.id] ?? 0 : 0;
  const insufficientCrypto = reqCryptoAmount > userCoinHeld;

  function handleSelectVendor(vendor) {
    setVendorUpi(vendor.upiId);
    setVendorName(vendor.name);
    setError('');
  }

  function handleSimulateScan() {
    setScanning(true);
    setError('');
    setTimeout(() => {
      const randomVendor = VENDOR_PRESETS[Math.floor(Math.random() * VENDOR_PRESETS.length)];
      setVendorUpi(randomVendor.upiId);
      setVendorName(randomVendor.name);
      setAmountInr(String(Math.floor(100 + Math.random() * 900)));
      setScanning(false);
    }, 1500);
  }

  async function handlePayment(e) {
    e.preventDefault();
    setError('');
    setSuccessTx(null);

    if (!vendorUpi.trim()) {
      setError('Please enter a Vendor UPI ID or select a preset.');
      return;
    }
    if (inrAmount <= 0) {
      setError('Enter a valid amount in ₹.');
      return;
    }
    if (!payCoin) {
      setError('Select a cryptocurrency to pay with.');
      return;
    }
    if (insufficientCrypto) {
      setError(`Insufficient ${payCoin.symbol} balance. You hold ${userCoinHeld.toFixed(4)} ${payCoin.symbol}.`);
      return;
    }

    setSubmitting(true);
    try {
      // Auto conversion: sell the exact coin amount (server credits INR),
      // and that credit is what the vendor is treated as having received.
      await sellCryptoUnits(payCoin, reqCryptoAmount);
      refreshHoldings();

      const tx = {
        id: `TX-QR-${Date.now().toString(36).toUpperCase()}`,
        vendorName: vendorName || vendorUpi.split('@')[0],
        vendorUpi,
        amountInr: inrAmount,
        cryptoUsed: payCoin.symbol,
        cryptoAmount: reqCryptoAmount,
        date: new Date().toISOString(),
        status: 'SUCCESS',
      };

      setPaymentHistory((prev) => [tx, ...prev]);
      setSuccessTx(tx);
      setAmountInr('');
      setVendorUpi('');
      setVendorName('');
    } catch (err) {
      setError(err.message || 'Payment failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="payments-page">
      <div className="dashboard-section-head">
        <h2>Crypto Vendor Payments (Auto UPI Conversion)</h2>
        <div className="algo-mode-tabs">
          <button
            className={`algo-mode-tab${activeTab === 'pay' ? ' active' : ''}`}
            onClick={() => { setActiveTab('pay'); setSuccessTx(null); }}
          >
            Pay Vendor
          </button>
          <button
            className={`algo-mode-tab${activeTab === 'qr' ? ' active' : ''}`}
            onClick={() => { setActiveTab('qr'); setSuccessTx(null); }}
          >
            Scan QR
          </button>
          <button
            className={`algo-mode-tab${activeTab === 'history' ? ' active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            History ({paymentHistory.length})
          </button>
        </div>
      </div>

      {successTx && (
        <div className="dashboard-card fade-in" style={{ borderColor: 'var(--color-success)', marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--color-success-dim)', color: 'var(--color-success)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckIcon width={20} height={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, color: 'var(--color-success)' }}>Payment Successful!</h3>
              <p style={{ margin: 0, fontSize: '0.85rem' }}>Paid to {successTx.vendorName} via Instant Crypto Conversion</p>
            </div>
          </div>
          <div className="asset-stat-row">
            <span>Transaction ID</span>
            <span className="mono">{successTx.id}</span>
          </div>
          <div className="asset-stat-row">
            <span>Vendor UPI</span>
            <span className="mono">{successTx.vendorUpi}</span>
          </div>
          <div className="asset-stat-row">
            <span>Amount Paid</span>
            <span className="mono">{formatINR(successTx.amountInr)}</span>
          </div>
          <div className="asset-stat-row">
            <span>Crypto Debited</span>
            <span className="mono">{successTx.cryptoAmount} {successTx.cryptoUsed}</span>
          </div>
        </div>
      )}

      {error && <div className="form-error-banner" role="alert">{error}</div>}

      {activeTab === 'pay' && (
        <div className="dashboard-columns wide-left" style={{ marginTop: 16 }}>
          <form className="dashboard-card fade-in" onSubmit={handlePayment} noValidate>
            <h3 style={{ marginBottom: 16 }}>Instant Pay via Crypto</h3>

            <div style={{ marginBottom: 16 }}>
              <label className="field-label" style={{ display: 'block', marginBottom: 6 }}>Pay With Crypto Asset</label>
              <select
                className="algo-select"
                value={selectedCrypto || payCoin?.id || ''}
                onChange={(e) => setSelectedCrypto(e.target.value)}
              >
                {coins.map((c) => {
                  const h = holdings?.[c.id] ?? 0;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.symbol}) &mdash; Balance: {h.toFixed(4)} {c.symbol}
                    </option>
                  );
                })}
              </select>
            </div>

            <FormInput
              label="Vendor UPI ID (BHIM / GPay / PhonePe / Paytm)"
              name="vendorUpi"
              type="text"
              placeholder="e.g. merchant@upi or starbucks@icici"
              value={vendorUpi}
              onChange={(e) => setVendorUpi(e.target.value)}
            />

            <FormInput
              label="Vendor Name (Optional)"
              name="vendorName"
              type="text"
              placeholder="e.g. Starbucks Coffee"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
            />

            <FormInput
              label="Payment Amount (\u20B9)"
              name="amountInr"
              type="number"
              min="1"
              placeholder="Enter amount in ₹"
              value={amountInr}
              onChange={(e) => setAmountInr(e.target.value)}
            />

            {inrAmount > 0 && payCoin && (
              <div className="swap-breakdown" style={{ marginTop: 16, marginBottom: 16 }}>
                <div>
                  <span>Conversion Rate</span>
                  <span className="mono">1 {payCoin.symbol} = {formatINR(coinPriceInr)}</span>
                </div>
                <div>
                  <span>Required Crypto</span>
                  <span className="mono text-success">{reqCryptoAmount} {payCoin.symbol}</span>
                </div>
                <div>
                  <span>Network / Conversion Fee</span>
                  <span className="mono">₹0.00 (Zero Fee Demo)</span>
                </div>
                <div className="swap-breakdown-total">
                  <span>Vendor Receives</span>
                  <span className="mono">{formatINR(inrAmount)} (via Instant UPI settlement)</span>
                </div>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={submitting || !inrAmount || insufficientCrypto}
            >
              {submitting ? (
                <>
                  <span className="btn-spinner" aria-hidden="true" /> Converting & Paying...
                </>
              ) : insufficientCrypto ? (
                `Insufficient ${payCoin?.symbol || 'Crypto'} Balance`
              ) : (
                `Pay ${formatINR(inrAmount)} to Vendor`
              )}
            </button>
          </form>

          <div className="dashboard-card fade-in">
            <h3 style={{ marginBottom: 12 }}>Popular Vendor Presets</h3>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.88rem', marginBottom: 16 }}>
              Select a verified vendor to auto-fill their UPI handles for instant demo payment.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {VENDOR_PRESETS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleSelectVendor(v)}
                  style={{
                    padding: 12,
                    borderRadius: 'var(--radius-sm)',
                    background: vendorUpi === v.upiId ? 'var(--color-primary-dim)' : 'var(--color-surface)',
                    border: '1px solid ' + (vendorUpi === v.upiId ? 'var(--color-primary)' : 'var(--color-border)'),
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: '1.2rem', marginBottom: 4 }}>{v.icon}</div>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{v.name}</div>
                  <div style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem' }} className="mono">
                    {v.upiId}
                  </div>
                </button>
              ))}
            </div>

            <div style={{ marginTop: 24, padding: 12, background: 'var(--color-bg-elevated)', borderRadius: 'var(--radius-sm)', display: 'flex', alignItems: 'center', gap: 10 }}>
              <ShieldIcon width={20} height={20} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
              <span style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                Powered by Auto-Conversion Protocol: Your crypto is liquidated at real-time market rates and settled via UPI instantly.
              </span>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'qr' && (
        <div className="dashboard-card fade-in" style={{ maxWidth: 520, margin: '16px auto', textAlign: 'center' }}>
          <h3 style={{ marginBottom: 8 }}>Scan Merchant UPI QR Code</h3>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', marginBottom: 24 }}>
            Scan any BHIM UPI, GPay, Paytm, or PhonePe QR code to pay using your crypto balance.
          </p>

          <div
            style={{
              width: 240,
              height: 240,
              margin: '0 auto 24px',
              border: '2px dashed var(--color-primary)',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--color-bg-elevated)',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            {scanning ? (
              <div>
                <span className="spinner" style={{ width: 36, height: 36, marginBottom: 12 }} />
                <p style={{ margin: 0, fontSize: '0.85rem' }}>Scanning QR Code...</p>
              </div>
            ) : (
              <div>
                <QrCodeIcon width={64} height={64} style={{ color: 'var(--color-primary)', marginBottom: 12 }} />
                <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                  Camera Ready
                </p>
              </div>
            )}
          </div>

          <button className="btn btn-primary" onClick={handleSimulateScan} disabled={scanning}>
            <ScanIcon width={18} height={18} /> {scanning ? 'Scanning...' : 'Simulate QR Scan'}
          </button>
        </div>
      )}

      {activeTab === 'history' && (
        <div className="dashboard-card fade-in" style={{ marginTop: 16 }}>
          <h3>Vendor Payment History</h3>
          {paymentHistory.length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)', padding: '24px 0' }}>
              No QR or vendor payments made yet. Use the "Pay Vendor" tab to make your first payment.
            </p>
          ) : (
            <div className="crypto-table-wrap" style={{ marginTop: 16 }}>
              <table className="crypto-table">
                <thead>
                  <tr>
                    <th>Tx ID</th>
                    <th>Vendor</th>
                    <th>UPI ID</th>
                    <th>Amount (\u20B9)</th>
                    <th>Crypto Converted</th>
                    <th>Status</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {paymentHistory.map((tx) => (
                    <tr key={tx.id}>
                      <td className="mono">{tx.id}</td>
                      <td>{tx.vendorName}</td>
                      <td className="mono">{tx.vendorUpi}</td>
                      <td className="mono">{formatINR(tx.amountInr)}</td>
                      <td className="mono">{tx.cryptoAmount} {tx.cryptoUsed}</td>
                      <td>
                        <span className="change-pill positive">SUCCESS</span>
                      </td>
                      <td className="mono">{new Date(tx.date).toLocaleTimeString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
