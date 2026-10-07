/**
 * Redux Toolkit slice managing all cart state.
 * Each line item: { lineId, id, name, symbol, image, price, unitInr, quantity }
 */
import { createSlice } from '@reduxjs/toolkit';

const initialState = {
  items: [],
};

const cartSlice = createSlice({
  name: 'cart',
  initialState,
  reducers: {
    addToCart(state, action) {
      const { coin, unitInr } = action.payload;
      const lineId = `${coin.id}-${unitInr}`;
      const existing = state.items.find((item) => item.lineId === lineId);
      if (existing) {
        existing.quantity += 1;
      } else {
        state.items.push({
          lineId,
          id: coin.id,
          name: coin.name,
          symbol: coin.symbol,
          image: coin.image ?? '',
          price: coin.price,
          unitInr,
          quantity: 1,
        });
      }
    },

    removeFromCart(state, action) {
      state.items = state.items.filter((item) => item.lineId !== action.payload);
    },

    increaseQuantity(state, action) {
      const item = state.items.find((i) => i.lineId === action.payload);
      if (item) item.quantity += 1;
    },

    decreaseQuantity(state, action) {
      const item = state.items.find((i) => i.lineId === action.payload);
      if (item && item.quantity > 1) item.quantity -= 1;
    },

    clearCart(state) {
      state.items = [];
    },
  },
});

export const {
  addToCart,
  removeFromCart,
  increaseQuantity,
  decreaseQuantity,
  clearCart,
} = cartSlice.actions;

// Selectors
export const selectCartItems = (state) => state.cart.items;
export const selectCartCount = (state) =>
  state.cart.items.reduce((sum, item) => sum + item.quantity, 0);
export const selectCartTotalInr = (state) =>
  state.cart.items.reduce((sum, item) => sum + item.unitInr * item.quantity, 0);

export default cartSlice.reducer;
