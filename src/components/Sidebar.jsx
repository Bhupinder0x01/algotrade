import { NavLink, useNavigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { clearCart } from '../store/cartSlice';
import Logo from './Logo';
import { useAuth } from '../context/AuthContext';
import { GridIcon, TrendUpIcon, WalletIcon, PowerIcon, CartIcon, BoltIcon, QrCodeIcon, ChartIcon } from './icons';

const NAV_ITEMS = [
  { label: 'Dashboard', icon: GridIcon, to: '/dashboard' },
  { label: 'Market', icon: TrendUpIcon, to: '/dashboard/market' },
  { label: 'Algo Trading', icon: BoltIcon, to: '/dashboard/algo' },
  { label: 'Analytics', icon: ChartIcon, to: '/dashboard/analytics' },
  { label: 'Wallet', icon: WalletIcon, to: '/dashboard/wallet' },
  { label: 'Payments', icon: QrCodeIcon, to: '/dashboard/payments' },
  { label: 'Cart', icon: CartIcon, to: '/dashboard/cart' },
  { label: 'UPI', icon: null, symbol: '\u20B9', to: '/dashboard/upi' },
];

export default function Sidebar() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const handleLogout = () => {
    dispatch(clearCart());
    logout();
    navigate('/', { replace: true });
  };

  return (
    <aside className="sidebar" aria-label="Main navigation">
      <div className="sidebar-logo">
        <Logo size={28} />
      </div>

      <nav className="sidebar-nav">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.label}
              to={item.to}
              end
              className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}
            >
              <span className="sidebar-icon" aria-hidden="true">
                {Icon ? <Icon width={18} height={18} /> : item.symbol}
              </span>
              <span className="link-label">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <button
          className="sidebar-link"
          onClick={handleLogout}
          style={{ width: '100%' }}
          aria-label="Log out"
        >
          <span className="sidebar-icon" aria-hidden="true">
            <PowerIcon width={18} height={18} />
          </span>
          <span className="link-label">Logout</span>
        </button>
      </div>
    </aside>
  );
}