/**
 * Redux store configuration with localStorage persistence for the cart.
 */
import { configureStore } from '@reduxjs/toolkit';
import cartReducer from './cartSlice';

const STORAGE_KEY = 'algotrade_cart';

function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved?.items)) {
      return {
        items: saved.items.filter(
          (i) => i.lineId && i.unitInr > 0 && i.quantity > 0
        ),
      };
    }
  } catch {
    // Corrupted data — fall back to empty cart
  }
  return undefined;
}

const store = configureStore({
  reducer: {
    cart: cartReducer,
  },
  preloadedState: { cart: loadCart() },
  devTools: import.meta.env.DEV,
});

// Persist cart to localStorage on every state change
store.subscribe(() => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store.getState().cart));
  } catch {
    // Storage full or blocked — cart still works in memory
  }
});

export default store;
