import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import PublicRoute from './components/PublicRoute';

// Lazy-loaded pages for code splitting
const Landing = lazy(() => import('./pages/Landing'));
const Login = lazy(() => import('./pages/Login'));
const Signup = lazy(() => import('./pages/Signup'));
const About = lazy(() => import('./pages/About'));
const NotFound = lazy(() => import('./pages/NotFound'));
const DashboardLayout = lazy(() => import('./pages/DashboardLayout'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Market = lazy(() => import('./pages/Market'));
const Wallet = lazy(() => import('./pages/Wallet'));
const UpiPayment = lazy(() => import('./pages/UpiPayment'));
const AssetDetail = lazy(() => import('./pages/AssetDetail'));
const Cart = lazy(() => import('./pages/Cart'));
const Checkout = lazy(() => import('./pages/Checkout'));
const OrderSummary = lazy(() => import('./pages/OrderSummary'));
const AlgoTrading = lazy(() => import('./pages/AlgoTrading'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Payments = lazy(() => import('./pages/Payments'));

function LoadingFallback() {
  return (
    <div className="route-loading" role="status" aria-live="polite">
      <span className="spinner" />
      <span className="sr-only">Loading...</span>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<LoadingFallback />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/about" element={<About />} />
            <Route path="/products" element={<Navigate to="/dashboard/market" replace />} />
            <Route path="/cart" element={<Navigate to="/dashboard/cart" replace />} />

            <Route
              path="/login"
              element={
                <PublicRoute>
                  <Login />
                </PublicRoute>
              }
            />
            <Route
              path="/signup"
              element={
                <PublicRoute>
                  <Signup />
                </PublicRoute>
              }
            />

            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <DashboardLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Dashboard />} />
              <Route path="market" element={<Market />} />
              <Route path="algo" element={<AlgoTrading />} />
              <Route path="analytics" element={<Analytics />} />
              <Route path="wallet" element={<Wallet />} />
              <Route path="payments" element={<Payments />} />
              <Route path="cart" element={<Cart />} />
              <Route path="checkout" element={<Checkout />} />
              <Route path="order-summary" element={<OrderSummary />} />
              <Route path="upi" element={<UpiPayment />} />
              <Route path="asset/:coinId" element={<AssetDetail />} />
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}