import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useCart } from "../contexts/CartContext";
import type { CartItem } from "../components/BookingModal";
import { CategoryIcon } from "../components/CategoryIcon";
import { catName, catSlug, subCatName, type Service, useServices } from "../lib/catalog";

type Props = { onLoginClick: () => void };

const BEAUTY_CATEGORY_ORDER = ["Salon for Women", "Hair Studio for Women", "Makeup, Saree & Styling", "Makeup Saree Styling"];

const isBeautyCategory = (name: string): boolean => {
  const value = name.toLowerCase();
  return value === "salon for women" || value === "hair studio for women" ||
    value === "makeup saree styling" || value === "makeup, saree & styling";
};

const activeService = (service: Service): boolean =>
  service.isActive !== false && (!service.subCategory || typeof service.subCategory === "string" || (service.subCategory as { isActive?: boolean }).isActive !== false);

function serviceImage(service: Service): string {
  return service.webMedia360?.[0]?.trim() || service.webImageUrl?.trim() || service.imageUrl?.trim() || "";
}

export default function BeautyWomenPreviewPage({ onLoginClick }: Props) {
  const { user } = useAuth();
  const { addItem } = useCart();
  const navigate = useNavigate();
  const { categories, loading } = useServices();

  const beautyCategories = useMemo(() => categories.filter((category) => isBeautyCategory(category.name)).sort((a, b) => {
    const ai = BEAUTY_CATEGORY_ORDER.indexOf(a.name);
    const bi = BEAUTY_CATEGORY_ORDER.indexOf(b.name);
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
  }), [categories]);

  const addService = (service: Service) => {
    if (!user) { onLoginClick(); return; }
    addItem({
      cartKey: service._id,
      serviceId: service._id,
      name: service.name,
      price: service.price,
      quantity: 1,
      category: catName(service.category),
      cancellationPolicyType: service.cancellationPolicyType,
      cancellationTiers: service.cancellationTiers,
      sinceBookingTiers: service.sinceBookingTiers,
      cancellationGrace: service.cancellationGrace,
    } satisfies CartItem);
    navigate("/cart");
  };

  return (
    <main className="bg-bg min-h-screen pb-16">
      <div className="max-w-6xl mx-auto px-4 py-6">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink mb-4 transition">← All Categories</Link>
        <div className="flex items-center gap-3 mb-5">
          <div className="w-12 h-12 rounded-2xl bg-white shadow-sm border border-border flex items-center justify-center shrink-0 text-2xl text-primary">♡</div>
          <div>
            <p className="text-[11px] font-bold text-primary uppercase tracking-widest">QuickQare beauty</p>
            <h1 className="text-2xl font-extrabold text-ink tracking-tight leading-tight">Beauty for women</h1>
            <p className="text-xs text-muted">Admin-managed salon, hair, makeup, saree and styling services</p>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-border p-4 mb-5 shadow-sm">
          <p className="text-xs text-muted leading-relaxed">Prices, photos, descriptions, durations, subcategories and active status are read from the QuickQare admin service catalog.</p>
        </div>

        {loading ? <div className="py-16 text-center text-muted">Loading beauty services…</div> : beautyCategories.length === 0 ? (
          <div className="bg-white rounded-2xl border border-border p-8 text-center shadow-sm">
            <p className="text-3xl mb-3">✦</p>
            <p className="font-bold text-ink">Beauty services are not configured yet.</p>
            <p className="mt-1 text-xs text-muted">An admin can create or seed the Beauty for Women categories and services.</p>
          </div>
        ) : (
          <div className="space-y-10">
            {beautyCategories.map((category) => {
              const subcategoryMap = new Map<string, Service[]>();
              category.services.filter(activeService).forEach((service) => {
                const name = subCatName(service.subCategory) || "Other services";
                const current = subcategoryMap.get(name) || [];
                current.push(service);
                subcategoryMap.set(name, current);
              });
              const preferredOrder = ["Hair care", "Bleach & detan", "Pedicure", "Manicure", "Facials & cleanups", "Threading", "Waxing"];
              const subcategories = Array.from(subcategoryMap.entries()).sort(([a], [b]) => {
                const ai = preferredOrder.indexOf(a);
                const bi = preferredOrder.indexOf(b);
                return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.localeCompare(b);
              });
              const activeServices = category.services.filter(activeService);
              if (!activeServices.length) return null;
              return (
                <section key={category.id}>
                  <div className="mb-4 flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white shadow-sm border border-border text-xl text-primary">✦</div>
                    <div>
                      <h2 className="text-[17px] font-extrabold text-ink tracking-tight">{category.name}</h2>
                      <p className="text-xs text-muted">{subcategories.length} categories · {activeServices.length} services</p>
                    </div>
                  </div>
                  <div className="space-y-7">
                    {subcategories.map(([name, services]) => (
                      <div key={name}>
                        <div className="mb-3 flex items-end justify-between gap-3">
                          <div>
                            <h3 className="text-base font-extrabold tracking-tight text-ink">{name}</h3>
                            <p className="mt-0.5 text-[11px] text-muted">{services.length} service{services.length === 1 ? "" : "s"} · choose what suits you</p>
                          </div>
                          <span className="hidden text-[11px] font-semibold text-primary sm:block">From ₹{Math.min(...services.map((service) => service.price))}</span>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {services.map((service) => {
                            const image = serviceImage(service);
                            return (
                              <article key={service._id} className="overflow-hidden rounded-2xl bg-white shadow-[0_2px_12px_rgba(0,0,0,0.06)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_8px_28px_rgba(0,0,0,0.12)]">
                                <div className="relative aspect-[16/9] overflow-hidden bg-gray-50">
                                  {image ? <img src={image} alt={service.name} className="h-full w-full object-cover" loading="lazy" onError={(event) => { (event.target as HTMLImageElement).style.display = "none"; }} /> : <div className="flex h-full items-center justify-center"><CategoryIcon slug={catSlug(service.category)} size={52} color="#D1D5DB" /></div>}
                                  {service.duration ? <span className="absolute right-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold text-white">⏱ {service.duration} min</span> : null}
                                </div>
                                <div className="p-3.5">
                                  <div className="flex items-start justify-between gap-3">
                                    <h4 className="text-[13px] font-bold leading-snug text-ink">{service.name}</h4>
                                    <span className="shrink-0 text-sm font-extrabold text-ink">₹{service.price}</span>
                                  </div>
                                  {service.description ? <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-muted">{service.description}</p> : <p className="mt-2 text-[11px] text-muted">Professional at-home service</p>}
                                  <button type="button" onClick={() => addService(service)} className="btn-primary mt-3 w-full py-2 text-xs">Add to cart</button>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
