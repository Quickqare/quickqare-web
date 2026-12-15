import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useCart } from "../contexts/CartContext";
import type { CartItem } from "../components/BookingModal";
import PhotoCarousel from "../components/PhotoCarousel";
import PhotoViewer from "../components/PhotoViewer";
import { CategoryIcon, WomenSalonIcon } from "../components/CategoryIcon";
import OptimizedImg from "../components/OptimizedImg";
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

const serviceImage = (service: Service): string =>
  service.webMedia360?.[0]?.trim() || service.webImageUrl?.trim() || service.imageUrl?.trim() || "";

const faceWaxingAreaImage = (service: Service | undefined, areaKey: string): string =>
  service?.faceWaxingAreaImages?.[areaKey]?.trim() || "";

type BeautyCard = { type: "options" | "service"; title: string; services: Service[] };

const optionGroupName = (service: Service): string =>
  subCatName(service.subCategory).replace(/\s+options$/i, "").trim() || service.name;

const isWaxingService = (service: Service): boolean => /wax/i.test(`${service.name} ${subCatName(service.subCategory)}`);
const isFaceWaxingService = (service: Service): boolean =>
  /(?:face|facial).*wax|wax.*(?:face|facial)/i.test(`${service.name} ${subCatName(service.subCategory)}`) ||
  /upper\s*-?\s*lip|sidelock|jawline|forehead|chin|full\s*face/i.test(service.name) && /wax/i.test(subCatName(service.subCategory));

const beautyGroupName = (service: Service): string => {
  const group = optionGroupName(service);
  return isFaceWaxingService(service) ? "Waxing" : group;
};

const FACE_WAX_AREAS = [
  { key: "upper-lip", label: "Upper lip", note: "A neat, precise finish around the upper-lip area." },
  { key: "chin", label: "Chin", note: "Targeted removal for a clean, even-looking chin area." },
  { key: "forehead", label: "Forehead", note: "Gentle waxing to tidy fine hair across the forehead." },
  { key: "sidelocks", label: "Sidelocks", note: "Cleans up the hairline at the sides of the face." },
  { key: "jawline", label: "Jawline", note: "A defined, smooth finish along the jawline." },
  { key: "neck", label: "Neck", note: "Careful removal across the front of the neck." },
  { key: "full-face", label: "Full face", note: "A complete face waxing session covering the listed areas." },
] as const;

const faceWaxAreaKey = (name: string): string | null => {
  const value = name.toLowerCase();
  if (/full\s*face|whole\s*face/.test(value)) return "full-face";
  if (/upper\s*lip|upper-lip/.test(value)) return "upper-lip";
  if (/sidelock|side\s*lock/.test(value)) return "sidelocks";
  if (/jawline/.test(value)) return "jawline";
  if (/forehead/.test(value)) return "forehead";
  if (/chin/.test(value)) return "chin";
  if (/neck/.test(value)) return "neck";
  return null;
};

function FaceWaxingOptionsPage({ services, onClose, onAdd }: { services: Service[]; onClose: () => void; onAdd: (service: Service) => void }) {
  const baseService = services.find((service) => !faceWaxAreaKey(service.name)) || services[0];
  const mappedServices = new Map<string, Service>();
  services.forEach((service) => {
    const key = faceWaxAreaKey(service.name);
    if (key && !mappedServices.has(key)) mappedServices.set(key, service);
  });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  return (
    <div className="fixed inset-0 z-[55] overflow-y-auto bg-bg" role="dialog" aria-modal="true" aria-label="Face waxing areas">
      <div className="mx-auto min-h-screen w-full max-w-5xl px-4 pb-10 sm:px-6 lg:px-8">
        <div className="sticky top-0 z-20 -mx-4 flex items-center justify-between border-b border-border bg-bg/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <button type="button" onClick={onClose} className="inline-flex items-center gap-2 text-sm font-bold text-ink transition hover:text-primary">
            <span className="text-xl leading-none">←</span> Back to waxing
          </button>
          <span className="rounded-full bg-primary/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-primary">QuickQare beauty</span>
        </div>

        <div className="py-7 sm:py-10">
          <div className="max-w-2xl">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Choose your area</p>
            <h1 className="mt-2 text-3xl font-extrabold leading-tight tracking-tight text-ink sm:text-4xl">Face waxing, made simple</h1>
            <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">Pick one area for a quick touch-up, or choose full face for a complete smooth finish. Your professional will work in small sections and check your comfort along the way.</p>
          </div>

          <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FACE_WAX_AREAS.map((area, index) => {
              const service = mappedServices.get(area.key) || baseService;
              const image = faceWaxingAreaImage(baseService, area.key) || (service ? serviceImage(service) : "");
              return (
                <div key={area.key} className={`flex min-h-[188px] flex-col rounded-2xl border bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.05)] ${area.key === "full-face" ? "border-primary/45 ring-1 ring-primary/10" : "border-border"}`}>
                  <div className="relative aspect-[3/2] overflow-hidden rounded-xl bg-gray-50">
                    {image ? <PhotoViewer photos={[image]} alt={`${area.label} waxing`}><OptimizedImg src={image} alt={`${area.label} waxing`} className="h-full w-full object-cover" loading="lazy" onError={(event) => { (event.target as HTMLImageElement).style.display = "none"; }} /></PhotoViewer> : <div className="flex h-full items-center justify-center"><CategoryIcon slug={catSlug(service?.category)} size={46} color="#D1D5DB" /></div>}
                    <div className="absolute left-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-white/90 text-[10px] font-extrabold text-primary shadow-sm">{String(index + 1).padStart(2, "0")}</div>
                    {area.key === "full-face" ? <span className="absolute right-2.5 top-2.5 rounded-full bg-primary-dark px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-white">Complete</span> : null}
                  </div>
                  <h2 className="mt-4 text-base font-extrabold text-ink">{area.label} waxing</h2>
                  <p className="mt-1.5 flex-1 text-xs leading-relaxed text-muted">{area.note}</p>
                  {service ? (
                    <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3">
                      <div><span className="text-base font-extrabold text-ink">₹{service.price}</span>{service.duration ? <span className="ml-1 text-[10px] text-muted">· {service.duration} min</span> : null}</div>
                      <button type="button" onClick={() => onAdd(service)} className="btn-mehendi px-3 py-1.5 text-xs">Add</button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="mt-8 grid gap-3 rounded-2xl border border-border bg-white p-4 sm:grid-cols-3 sm:p-5">
            {[
              ["01", "Clean start", "Skin is gently cleansed and prepared before waxing."],
              ["02", "Small sections", "Wax is applied carefully with attention to comfort."],
              ["03", "Calm finish", "Residue is removed and soothing aftercare is applied."],
            ].map(([number, title, text]) => (
              <div key={number} className="flex gap-3 sm:block">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-[10px] font-extrabold text-primary sm:mb-3">{number}</span>
                <div><h3 className="text-xs font-extrabold text-ink">{title}</h3><p className="mt-1 text-[11px] leading-relaxed text-muted">{text}</p></div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-primary/15 bg-primary/[0.06] p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Aftercare</p>
              <h3 className="mt-1 text-sm font-extrabold text-ink">Keep the finish calm</h3>
              <p className="mt-2 text-xs leading-relaxed text-muted">Use a cool compress if needed, keep the area clean and apply a gentle, fragrance-free moisturiser once the skin feels settled.</p>
            </div>
            <div className="rounded-2xl border border-[#f5d9b5] bg-[#fff7ed] p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#b45309]">For the first day</p>
              <h3 className="mt-1 text-sm font-extrabold text-ink">Skip heat and strong products</h3>
              <p className="mt-2 text-xs leading-relaxed text-muted">Avoid makeup, perfume, active skincare, scrubs, steam, swimming and intense workouts for 12–24 hours.</p>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-4 rounded-2xl bg-[#17261f] p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9de4bb]">Before you start</p>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/80">Avoid active skincare, scrubs and makeup on the area before your appointment. Let your professional know about recent peels, irritation or sensitive skin.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function WaxServiceDetails({ service, onClose, onAdd }: { service: Service; onClose: () => void; onAdd: (service: Service) => void }) {
  const image = serviceImage(service);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  const steps = [
    { number: "01", title: "Skin check & prep", text: "Your professional checks the area, cleans the skin and uses a light prep layer so the wax can work evenly.", icon: "✦" },
    { number: "02", title: "Comfort-first waxing", text: "Wax is spread in small sections in the direction of hair growth, then removed with a controlled, supported pull.", icon: "↗" },
    { number: "03", title: "Soothe & finish", text: "Any residue is cleared and a calming after-wax product is applied before your professional packs up.", icon: "⌁" },
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/60 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div className="relative flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[2rem] bg-bg shadow-2xl sm:rounded-[2rem]" onClick={(event) => event.stopPropagation()}>
        <div className="absolute right-4 top-4 z-10">
          <button type="button" aria-label="Close wax guide" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-2xl leading-none text-ink shadow-lg transition hover:bg-white">×</button>
        </div>

        <div className="overflow-y-auto">
          <div className="relative min-h-[190px] overflow-hidden bg-[#17261f] sm:min-h-[245px]">
            {image ? <OptimizedImg src={image} alt="" sizes="(min-width: 640px) 640px, 100vw" className="absolute inset-0 h-full w-full object-cover opacity-75" onError={(event) => { (event.target as HTMLImageElement).style.display = "none"; }} /> : null}
            <div className="absolute inset-0 bg-gradient-to-t from-[#17261f] via-[#17261f]/45 to-transparent" />
            <div className="relative flex min-h-[190px] flex-col justify-end p-5 sm:min-h-[245px] sm:p-7">
              <span className="mb-2 inline-flex w-fit items-center rounded-full bg-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white backdrop-blur-sm">QuickQare wax guide</span>
              <h2 className="max-w-xl text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-3xl">{service.name}</h2>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-white/80">
                <span>₹{service.price}</span>
                {service.duration ? <span>• {service.duration} min</span> : null}
                <span>• At-home appointment</span>
              </div>
            </div>
          </div>

          <div className="space-y-5 p-4 sm:space-y-6 sm:p-7">
            <section className="rounded-2xl border border-primary/15 bg-primary/[0.06] p-4 sm:p-5">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Before you book</p>
              <p className="mt-2 text-sm leading-relaxed text-ink">Hair is best left around 5–7 mm long for a smoother appointment. Please tell your professional about very sensitive, sunburnt or irritated skin before starting.</p>
            </section>

            <section>
              <div className="mb-4 flex items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Your appointment, at a glance</p>
                  <h3 className="mt-1 text-xl font-extrabold tracking-tight text-ink">What happens during the service</h3>
                </div>
                <span className="hidden rounded-full bg-white px-3 py-1 text-[10px] font-bold text-muted shadow-sm sm:inline-flex">3 simple stages</span>
              </div>
              <div className="space-y-3">
                {steps.map((step, index) => (
                  <div key={step.number} className="relative flex gap-3 rounded-2xl border border-border bg-white p-3.5 sm:gap-4 sm:p-4">
                    {index < steps.length - 1 ? <span className="absolute bottom-[-14px] left-[29px] z-10 h-3 border-l border-dashed border-primary/35" /> : null}
                    <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <span className="text-[9px] font-bold">{step.number}</span>
                      <span className="text-sm leading-none">{step.icon}</span>
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold text-ink">{step.title}</h4>
                      <p className="mt-1 text-xs leading-relaxed text-muted">{step.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-white p-4 sm:p-5">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">After-wax care</p>
              <h3 className="mt-1 text-xl font-extrabold tracking-tight text-ink">Help your skin settle comfortably</h3>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl bg-[#f1faf5] p-3.5">
                  <p className="text-xs font-extrabold text-[#147a4b]">Do this</p>
                  <ul className="mt-2 space-y-2 text-xs leading-relaxed text-ink">
                    <li className="flex gap-2"><span className="text-[#147a4b]">✓</span><span>Wear loose, breathable clothing for the rest of the day.</span></li>
                    <li className="flex gap-2"><span className="text-[#147a4b]">✓</span><span>Use a gentle, fragrance-free moisturiser once the skin feels calm.</span></li>
                    <li className="flex gap-2"><span className="text-[#147a4b]">✓</span><span>Keep the area clean and avoid unnecessary touching.</span></li>
                  </ul>
                </div>
                <div className="rounded-xl bg-[#fff7ed] p-3.5">
                  <p className="text-xs font-extrabold text-[#b45309]">Pause for now</p>
                  <ul className="mt-2 space-y-2 text-xs leading-relaxed text-ink">
                    <li className="flex gap-2"><span className="text-[#b45309]">×</span><span>Skip hot showers, steam, swimming and intense workouts for 12–24 hours.</span></li>
                    <li className="flex gap-2"><span className="text-[#b45309]">×</span><span>Avoid perfume, deodorant, active skincare and scrubs on the area for a day.</span></li>
                    <li className="flex gap-2"><span className="text-[#b45309]">×</span><span>Do not wax over cuts, rashes, sunburn or freshly exfoliated skin.</span></li>
                  </ul>
                </div>
              </div>
            </section>

            <p className="text-[11px] leading-relaxed text-muted">A little pinkness immediately after waxing can be normal. If your skin feels unusually painful or irritated, stop using products on the area and seek appropriate medical advice.</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-4 border-t border-border bg-white px-4 py-3.5 sm:px-7">
          <div><p className="text-[10px] text-muted">Book this option</p><p className="text-lg font-extrabold text-ink">₹{service.price}</p></div>
          <button type="button" onClick={() => onAdd(service)} className="btn-mehendi px-6 py-2.5 text-sm">Add to booking</button>
        </div>
      </div>
    </div>
  );
}

function BeautyOptionsModal({ title, services, onClose, onAdd, onViewGuide, onViewFaceWaxing }: { title: string; services: Service[]; onClose: () => void; onAdd: (service: Service) => void; onViewGuide: (service: Service) => void; onViewFaceWaxing: (services: Service[]) => void }) {
  const faceWaxingServices = title.toLowerCase() === "waxing" ? services.filter(isFaceWaxingService) : [];
  const faceWaxingParent = faceWaxingServices.find((service) => !faceWaxAreaKey(service.name)) || faceWaxingServices[0];
  const visibleServices = faceWaxingServices.length > 0 && faceWaxingParent
    ? [...services.filter((service) => !isFaceWaxingService(service)), { ...faceWaxingParent, name: "Face waxing" }]
    : services;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-bg p-4 sm:rounded-3xl sm:p-6" onClick={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-primary">Choose an option</p>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight text-ink">{title}</h2>
          </div>
          <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-xl text-muted shadow-sm hover:text-ink">×</button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {visibleServices.map((service) => {
            const image = serviceImage(service);
            const faceWaxing = title.toLowerCase() === "waxing" && isFaceWaxingService(service);
            return (
              <div key={service._id} className="bg-white rounded-2xl overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.06)] flex flex-col">
                <div className="relative aspect-[3/2] overflow-hidden bg-gray-50">
                  {image ? <PhotoViewer photos={[image]} alt={service.name}><OptimizedImg src={image} alt={service.name} className="h-full w-full object-contain" onError={(event) => { (event.target as HTMLImageElement).style.display = "none"; }} /></PhotoViewer> : <div className="flex h-full items-center justify-center"><CategoryIcon slug={catSlug(service.category)} size={52} color="#D1D5DB" /></div>}
                  {service.duration ? <span className="absolute right-3 top-3 rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-semibold text-white">⏱ {service.duration} min</span> : null}
                </div>
                <div className="p-3 flex flex-col flex-1">
                  <h3 className="text-[13px] font-bold leading-snug text-ink">{faceWaxing ? "Face waxing" : service.name}</h3>
                  {faceWaxing ? <p className="mt-1.5 text-[11px] leading-relaxed text-muted line-clamp-2">Choose upper lip, chin, forehead, sidelocks, jawline, neck or full face.</p> : service.description ? <p className="mt-1.5 text-[11px] leading-relaxed text-muted line-clamp-2">{service.description}</p> : null}
                  <div className="mt-3 flex items-center justify-between border-t border-border pt-2">
                    <div><span className="text-sm font-extrabold text-ink">₹{service.price}</span>{service.duration ? <span className="ml-1 text-[10px] text-muted">· {service.duration} min</span> : null}</div>
                    <div className="flex items-center gap-2">
                      {faceWaxing ? <button type="button" onClick={() => onViewFaceWaxing(faceWaxingServices)} className="rounded-lg border border-primary px-2.5 py-1.5 text-[11px] font-bold text-primary transition hover:bg-primary/5">View areas</button> : isWaxingService(service) ? <button type="button" onClick={() => onViewGuide(service)} className="rounded-lg border border-primary px-2.5 py-1.5 text-[11px] font-bold text-primary transition hover:bg-primary/5">How it works</button> : null}
                      {faceWaxing ? null : <button type="button" onClick={() => onAdd(service)} className="btn-mehendi py-1.5 px-3 text-xs">Add</button>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function BeautyWomenPreviewPage({ onLoginClick }: Props) {
  const { user } = useAuth();
  const { addItem } = useCart();
  const navigate = useNavigate();
  const { categories, loading } = useServices(["beauty"]);
  const [activeOptions, setActiveOptions] = useState<{ title: string; services: Service[] } | null>(null);
  const [activeFaceWaxing, setActiveFaceWaxing] = useState<Service[] | null>(null);
  const [activeGuide, setActiveGuide] = useState<Service | null>(null);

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
        <Link to="/" className="inline-flex items-center gap-1.5 py-1 text-sm text-muted hover:text-ink mb-4 transition">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          All Categories
        </Link>

        <div className="flex items-center gap-3 mb-5">
          <div className="w-12 h-12 rounded-2xl bg-white shadow-sm border border-border flex items-center justify-center shrink-0"><WomenSalonIcon size={26} color="#0A0A0A" /></div>
          <div>
            <h1 className="text-2xl font-extrabold text-ink tracking-tight leading-tight">Women’s Salon &amp; Self-Care</h1>
            <p className="text-xs text-muted">Salon, hair, makeup, saree and styling services at home</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-border p-4 mb-5 shadow-sm">
          <p className="text-[11px] font-bold text-primary uppercase tracking-widest mb-1">QuickQare beauty promise</p>
          <p className="text-xs text-muted mb-2.5">Personal care made easy, with professional service providers at your doorstep.</p>
          <ul className="space-y-1.5">
            <li className="flex items-start gap-2 text-xs text-ink"><span className="text-primary mt-0.5 shrink-0">✓</span>Salon and self-care services at home</li>
            <li className="flex items-start gap-2 text-xs text-ink"><span className="text-primary mt-0.5 shrink-0">✓</span>Clear prices, durations and service details</li>
            <li className="flex items-start gap-2 text-xs text-ink"><span className="text-primary mt-0.5 shrink-0">✓</span>Book online with QuickQare</li>
          </ul>
        </div>

        {loading ? <div className="py-16 text-center text-muted">Loading beauty services…</div> : beautyCategories.length === 0 ? (
          <div className="bg-white rounded-2xl border border-border p-8 text-center shadow-sm">
            <p className="text-3xl mb-3">✦</p>
            <p className="font-bold text-ink">Beauty services are not configured yet.</p>
            <p className="mt-1 text-xs text-muted">An admin can create or seed the women’s salon and self-care categories and services.</p>
          </div>
        ) : (
          <div className="space-y-8">
            {beautyCategories.map((category) => {
              const services = category.services.filter(activeService);
              if (services.length === 0) return null;
              const groups = new Map<string, Service[]>();
              services.forEach((service) => {
                const key = beautyGroupName(service);
                const current = groups.get(key) || [];
                current.push(service);
                groups.set(key, current);
              });
              const cards: BeautyCard[] = Array.from(groups.entries()).map(([title, groupedServices]) => ({
                type: groupedServices.length > 1 ? "options" : "service",
                title,
                services: groupedServices,
              }));
              return (
                <section key={category.id}>
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-11 h-11 rounded-2xl bg-white shadow-sm border border-border flex items-center justify-center shrink-0"><CategoryIcon slug={catSlug(services[0].category)} size={23} color="#0A0A0A" /></div>
                    <div>
                      <h2 className="text-[17px] font-extrabold text-ink tracking-tight">{category.name}</h2>
                      <p className="text-xs text-muted">{services.length} service{services.length !== 1 ? "s" : ""} · from ₹{Math.min(...services.map((service) => service.price))}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                    {cards.map((card) => {
                      if (card.type === "options") {
                        const first = card.services[0];
                        const image = serviceImage(first);
                        return (
                          <button type="button" key={`options-${card.title}`} onClick={() => setActiveOptions({ title: card.title, services: card.services })} className="text-left bg-white rounded-2xl overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.06)] hover:shadow-[0_8px_28px_rgba(0,0,0,0.12)] hover:-translate-y-0.5 transition-all duration-300 flex flex-col group">
                            <div className="relative w-full aspect-[3/2] bg-gray-50 overflow-hidden shrink-0">
                              {image ? <PhotoViewer photos={[image]} alt={card.title}><OptimizedImg src={image} alt={card.title} className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500" loading="lazy" /></PhotoViewer> : <div className="h-full flex items-center justify-center"><CategoryIcon slug={catSlug(first.category)} size={52} color="#D1D5DB" /></div>}
                              <div className="absolute top-3 right-3 rounded-full bg-primary-dark text-white text-[10px] font-bold px-2.5 py-1">{card.services.length} options</div>
                            </div>
                            <div className="p-3 flex flex-col flex-1"><h3 className="font-bold text-ink text-[13px] tracking-tight leading-snug">{card.title}</h3><p className="text-[11px] text-muted mt-1">Choose from {card.services.length} services</p><div className="flex items-center justify-between pt-2 border-t border-border mt-auto"><div><span className="text-[10px] text-muted">from </span><span className="font-extrabold text-ink text-sm">₹{Math.min(...card.services.map((service) => service.price))}</span></div><span className="text-primary text-xs font-bold">View →</span></div></div>
                          </button>
                        );
                      }
                      const service = card.services[0];
                      const galleryPhotos = service.webMedia360?.length ? service.webMedia360 : [];
                      const image = serviceImage(service);
                      const faceWaxing = isFaceWaxingService(service);
                      return (
                        <div key={service._id} className="bg-white rounded-2xl overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.06)] hover:shadow-[0_8px_28px_rgba(0,0,0,0.12)] hover:-translate-y-0.5 transition-all duration-300 flex flex-col group">
                          <div className="relative w-full aspect-[3/2] bg-gray-50 overflow-hidden shrink-0">
                            {galleryPhotos.length > 1 ? <PhotoCarousel photos={galleryPhotos} alt={service.name} imgClassName="object-contain" autoSlide={service.webAutoSlideEnabled !== false} intervalMs={(Number(service.webAutoSlideSeconds) > 0 ? Number(service.webAutoSlideSeconds) : 3) * 1000} /> : image ? <PhotoViewer photos={[image]} alt={service.name}><OptimizedImg src={image} alt={service.name} className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500" onError={(event) => { (event.target as HTMLImageElement).style.display = "none"; }} /></PhotoViewer> : null}
                            <div className={`absolute inset-0 flex items-center justify-center ${galleryPhotos.length > 1 || image ? "hidden" : ""}`}><CategoryIcon slug={catSlug(service.category)} size={52} color="#D1D5DB" /></div>
                            {service.duration ? <div className="absolute top-3 right-3 bg-black/40 backdrop-blur-sm text-white text-[11px] font-semibold px-2.5 py-1 rounded-full">⏱ {service.duration} min</div> : null}
                          </div>
                          <div className="p-3 flex flex-col flex-1">
                            {subCatName(service.subCategory) ? <span className="text-[9px] font-bold uppercase tracking-widest text-primary mb-1">{subCatName(service.subCategory)}</span> : null}
                            <h3 className="font-bold text-ink text-[13px] tracking-tight leading-snug mb-0.5">{service.name}</h3>
                            {service.description ? <p className="text-[11px] text-muted line-clamp-2 leading-relaxed flex-1 mb-2">{service.description}</p> : <div className="flex-1" />}
                            <div className="flex items-center justify-between pt-2 border-t border-border mt-auto">
                              <div><span className="text-[10px] text-muted">from </span><span className="font-extrabold text-ink text-sm">₹{service.price}</span></div>
                              <div className="flex items-center gap-2">
                                {faceWaxing ? <button type="button" onClick={() => setActiveFaceWaxing([service])} className="rounded-lg border border-primary px-2.5 py-1.5 text-[11px] font-bold text-primary transition hover:bg-primary/5">View areas</button> : isWaxingService(service) ? <button type="button" onClick={() => setActiveGuide(service)} className="rounded-lg border border-primary px-2.5 py-1.5 text-[11px] font-bold text-primary transition hover:bg-primary/5">How it works</button> : null}
                                {faceWaxing ? null : <button type="button" onClick={() => addService(service)} className="btn-mehendi text-xs px-3 py-1.5">Add</button>}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
      {activeFaceWaxing && <FaceWaxingOptionsPage services={activeFaceWaxing} onClose={() => setActiveFaceWaxing(null)} onAdd={(service) => { setActiveFaceWaxing(null); addService(service); }} />}
      {activeOptions && <BeautyOptionsModal title={activeOptions.title} services={activeOptions.services} onClose={() => setActiveOptions(null)} onAdd={(service) => { setActiveOptions(null); addService(service); }} onViewGuide={(service) => { setActiveOptions(null); setActiveGuide(service); }} onViewFaceWaxing={(services) => { setActiveOptions(null); setActiveFaceWaxing(services); }} />}
      {activeGuide && <WaxServiceDetails service={activeGuide} onClose={() => setActiveGuide(null)} onAdd={(service) => { setActiveGuide(null); addService(service); }} />}
    </main>
  );
}
