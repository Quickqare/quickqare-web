import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { CartItem } from "../components/BookingModal";

type CartContextValue = {
  items: CartItem[];
  addItem: (item: CartItem) => void;
  updateQuantity: (cartKey: string, quantity: number) => void;
  removeItem: (cartKey: string) => void;
  clear: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = "quickqare-cart";

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  const addItem = (item: CartItem) => {
    setItems((current) => {
      const existing = current.find((entry) => entry.cartKey === item.cartKey);
      if (!existing) return [...current, item];
      return current.map((entry) =>
        entry.cartKey === item.cartKey
          ? { ...entry, quantity: entry.quantity + item.quantity }
          : entry
      );
    });
  };

  return (
    <CartContext.Provider
      value={{
        items,
        addItem,
        updateQuantity: (cartKey, quantity) => setItems((current) =>
          quantity > 0
            ? current.map((item) => item.cartKey === cartKey ? { ...item, quantity } : item)
            : current.filter((item) => item.cartKey !== cartKey)
        ),
        removeItem: (cartKey) => setItems((current) => current.filter((item) => item.cartKey !== cartKey)),
        clear: () => setItems([]),
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart must be used inside CartProvider");
  return value;
}
