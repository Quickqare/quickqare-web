import { useState } from "react";
import { useNavigate } from "react-router-dom";
import BookingModal from "../components/BookingModal";
import { useCart } from "../contexts/CartContext";
import { getCartItemTotal, getMehendiPricingKey } from "../utils/mehendiPricing";

const acQuantityCap = (name: string): number => {
  if (/gas refill/i.test(name)) return 3;
  if (/split ac|window ac|less no cooling|power issue|unwanted noise|water leakage/i.test(name)) return 10;
  return 9;
};

const isMehendiHandsItem = (item: { name: string; pricingKey?: string | null }): boolean =>
  Boolean(item.pricingKey ?? getMehendiPricingKey(item.name));

export default function CartPage() {
  const { items, removeItem, updateQuantity, clear } = useCart();
  const navigate = useNavigate();
  const [checkingOut, setCheckingOut] = useState(false);
  const total = items.reduce((sum, item) => sum + getCartItemTotal(item, items), 0);

  if (items.length === 0) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-20 text-center">
        <h1 className="text-2xl font-bold text-ink">Your cart is empty</h1>
        <p className="text-muted mt-2">Add a service to see it here before checkout.</p>
        <button className="btn-primary mt-6" onClick={() => navigate("/")}>Browse services</button>
      </main>
    );
  }

  return (
    <>
      <main className="max-w-2xl mx-auto px-4 py-10">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-ink">Your cart</h1>
          <button className="text-sm text-red-500 hover:underline" onClick={clear}>Clear cart</button>
        </div>
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.cartKey} className="flex items-center justify-between gap-4 border border-border rounded-xl p-4 bg-white">
              <div>
                <p className="font-semibold text-ink">{item.name}</p>
                <p className="text-sm text-muted mt-1">
                  {isMehendiHandsItem(item)
                    ? `${item.quantity} hand${item.quantity > 1 ? "s" : ""}`
                    : `Qty ${item.quantity}`}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-bold text-ink">₹{getCartItemTotal(item, items).toLocaleString("en-IN")}</p>
                {/\bac\b|air conditioner/i.test(String(item.category || "")) && (
                  <div className="flex items-center justify-end border border-primary rounded-lg overflow-hidden mt-2">
                    <button type="button" onClick={() => updateQuantity(item.cartKey, item.quantity - 1)} className="w-7 h-7 text-primary font-bold hover:bg-primary/10">−</button>
                    <span className="px-2 text-xs font-bold text-ink">{item.quantity}</span>
                    <button type="button" onClick={() => updateQuantity(item.cartKey, item.quantity + 1)} disabled={item.quantity >= acQuantityCap(item.name)} className="w-7 h-7 text-primary font-bold hover:bg-primary/10 disabled:opacity-30">+</button>
                  </div>
                )}
                <button className="text-xs text-red-500 hover:underline mt-1" onClick={() => removeItem(item.cartKey)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-border mt-6 pt-4">
          <span className="font-bold text-ink">Total</span>
          <span className="text-xl font-extrabold text-primary">₹{total.toLocaleString("en-IN")}</span>
        </div>
        <button className="btn-primary w-full mt-6" onClick={() => setCheckingOut(true)}>Continue to checkout</button>
      </main>
      {checkingOut && (
        <BookingModal
          cart={items}
          onClose={() => setCheckingOut(false)}
          onSuccess={(bookingId) => { clear(); navigate(`/bookings/${bookingId}`); }}
        />
      )}
    </>
  );
}
