import { createContext, useContext, useEffect, useState } from 'react';
import {
  signupUser,
  loginUser,
  logoutUser,
  getSession,
  createWallet,
  payViaUpi,
  buyCoin,
  sellCoinByInr,
  sellCoinUnits,
  swapCoin,
} from '../api/backend';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);

  // Restore the session from the cookie the server set at login/signup.
  useEffect(() => {
    let active = true;
    getSession().then(({ user: restored }) => {
      if (!active) return;
      setUser(restored);
      setInitializing(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function signup(details) {
    const newUser = await signupUser(details);
    setUser(newUser);
    return newUser;
  }

  async function login(credentials) {
    const { user: loggedIn } = await loginUser(credentials);
    setUser(loggedIn);
    return loggedIn;
  }

  async function logout() {
    await logoutUser();
    setUser(null);
  }

  async function createUserWallet() {
    if (!user) throw new Error('You must be logged in.');
    const updated = await createWallet();
    setUser(updated);
    return updated;
  }

  async function payWithUpi(upiId, amount) {
    if (!user) throw new Error('You must be logged in.');
    const updated = await payViaUpi(upiId, amount);
    setUser(updated);
    return updated;
  }

  /**
   * Buy with a rupee amount. We send the coin (id + live USD price) to the
   * server; it converts, debits the wallet and returns the coin quantity.
   * Returns { user, holdings, coinAmount }.
   */
  async function buyCrypto(coin, amountInr, source = 'manual') {
    if (!user) throw new Error('You must be logged in.');
    const result = await buyCoin(coin, amountInr, source);
    // Trade endpoints return the user fields flat at the top level
    // ({ ...user, holdings, coinAmount }) with no nested `user` key.
    setUser(result.user ?? result);
    return result;
  }

  /** Sell a rupee amount. Returns { user, holdings, coinAmount, creditInr }. */
  async function sellCrypto(coin, amountInr, source = 'manual') {
    if (!user) throw new Error('You must be logged in.');
    const result = await sellCoinByInr(coin, amountInr, source);
    setUser(result.user ?? result);
    return result;
  }

  /** Sell an exact coin quantity (algo engine and vendor payments work in units). */
  async function sellCryptoUnits(coin, units, source = 'manual') {
    if (!user) throw new Error('You must be logged in.');
    const result = await sellCoinUnits(coin, units, source);
    setUser(result.user ?? result);
    return result;
  }

  async function swapAsset({ fromCoin, toCoin, fromAmount }) {
    if (!user) throw new Error('You must be logged in.');
    const result = await swapCoin({ fromCoin, toCoin, fromAmount });
    setUser(result.user ?? result);
    return result;
  }

  const value = {
    user,
    isAuthenticated: !!user,
    initializing,
    signup,
    login,
    logout,
    createUserWallet,
    payWithUpi,
    buyCrypto,
    sellCrypto,
    sellCryptoUnits,
    swapAsset,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
