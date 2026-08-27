import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useCart } from "../contexts/CartContext";
import type { CartItem } from "../components/BookingModal";
import { CategoryIcon, WomenSalonIcon } from "../components/CategoryIcon";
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

function BeautyOptionsModal({ title, services, onClose, onAdd }: { title: string; services: Service[]; onClose: () => void; onAdd: (service: Service) => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-bg p-4 sm:rounded-3xl sm:p-6" onClick={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-primary">Select a service</p>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight text-ink">{title}</h2>
          </div>
          <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-xl text-muted shadow-sm hover:text-ink">×</button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {services.map((service) => {
            const image = serviceImage(service);
            return (
              <div key={service._id} className="overflow-hidden rounded-2xl bg-white shadow-[0_2px_12px_rgba(0,0,0,0.06)]">
                <div className="relative aspect-[16/9] overflow-hidden bg-gray-50">
                  {image ? <img src={image} alt={service.name} className="h-full w-full object-cover" onError={(event) => { (event.target as HTMLImageElement).style.display = "none"; }} /> : <div className="flex h-full items-center justify-center"><CategoryIcon slug={catSlug(service.category)} size={54} color="#D1D5DB" /></div>}
                  {service.duration ? <span className="absolute right-3 top-3 rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-semibold text-white">⏱ {service.duration} min</span> : null}
                </div>
                <div className="p-3">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-[13px] font-bold leading-snug text-ink">{service.name}</h3>
                    <span className="shrink-0 text-sm font-extrabold text-ink">₹{service.price}</span>
                  </div>
                  {service.description ? <p className="mt-2 text-[11px] leading-relaxed text-muted">{service.description}</p> : null}
                  <button type="button" onClick={() => onAdd(service)} className="btn-primary mt-3 w-full py-2 text-xs">Add</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SubcategoryCard({ name, services, onOpen }: { name: string; services: Service[]; onOpen: () => void }) {
  const firstImage = services.map(serviceImage).find(Boolean) || "";
  const minPrice = Math.min(...services.map((service) => service.price));
  return (
    <button type="button" onClick={onOpen} className="bg-white rounded-2xl overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.06)] hover:shadow-[0_8px_28px_rgba(0,0,0,0.12)] hover:-translate-y-0.5 transition-all duration-300 text-left group">
      <div className="relative w-full aspect-[4/3] bg-gray-50 overflow-hidden">
        {firstImage ? <img src={firstImage} alt={name} className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500" onError={(event) => { (event.target as HTMLImageElement).style.display = "none"; }} /> : <div className="flex h-full items-center justify-center"><span className="text-5xl text-primary/30">✦</span></div>}
        <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
        <div className="absolute bottom-2 left-2.5 right-2.5">
          <p className="text-white font-extrabold text-[13px] tracking-tight leading-tight drop-shadow-sm">{name}</p>
          <p className="text-white/70 text-[10px] mt-0.5">{services.length} options · from ₹{minPrice}</p>
        </div>
      </div>
    </button>
  );
}

export default function BeautyWomenPreviewPage({ onLoginClick }: Props) {
  const { user } = useAuth();
  const { addItem } = useCart();
  const navigate = useNavigate();
  const { categories, loading } = useServices();
  const [activeSubcategory, setActiveSubcategory] = useState<{ name: string; services: Service[] } | null>(null);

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
    setActiveSubcategory(null);
    navigate("/cart");
  };

  return (
    <main className="bg-bg min-h-screen pb-16">
      <div className="max-w-6xl mx-auto px-4 py-6">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink mb-4 transition">← All Categories</Link>
        <div className="flex items-center gap-3 mb-5">
          <div className="w-12 h-12 rounded-2xl bg-white shadow-sm border border-border flex items-center justify-center shrink-0 text-primary"><WomenSalonIcon size={28} color="currentColor" /></div>
          <div>
            <p className="text-[11px] font-bold text-primary uppercase tracking-widest">QuickQare beauty</p>
            <h1 className="text-2xl font-extrabold text-ink tracking-tight leading-tight">Women’s Salon &amp; Self-Care</h1>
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
            <p className="mt-1 text-xs text-muted">An admin can create or seed the women’s salon and self-care categories and services.</p>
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
              const subcategories = Array.from(subcategoryMap.entries()).sort(([a], [b]) => a.localeCompare(b));
              return (
                <section key={category.id}>
                  <div className="mb-4 flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white shadow-sm border border-border text-xl text-primary">✦</div>
                    <div>
                      <h2 className="text-[17px] font-extrabold text-ink tracking-tight">{category.name}</h2>
                      <p className="text-xs text-muted">{subcategories.length} subcategories · {category.services.filter(activeService).length} services</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 mb-4">
                    {subcategories.map(([name]) => <span key={name} className="inline-flex items-center rounded-full bg-white border border-border px-3 py-1.5 text-[11px] font-semibold text-ink shadow-sm">{name}</span>)}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                    {subcategories.map(([name, services]) => <SubcategoryCard key={name} name={name} services={services} onOpen={() => setActiveSubcategory({ name, services })} />)}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
      {activeSubcategory && <BeautyOptionsModal title={activeSubcategory.name} services={activeSubcategory.services} onClose={() => setActiveSubcategory(null)} onAdd={addService} />}
    </main>
  );
}
