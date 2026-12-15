import { isOtherReason, reasonsOrDefault } from "../utils/cancelReasons";

/** "Why are you cancelling?": the admin's reasons as radio buttons; "Other" takes a few words. */
export default function CancelReasonPicker({
  reasons, value, detail, onChange,
}: {
  reasons?: string[];
  value: string | null;
  detail: string;
  onChange: (value: string, detail: string) => void;
}) {
  const list = reasonsOrDefault(reasons);
  return (
    <div className="mb-3" role="radiogroup" aria-label="Why are you cancelling?">
      <p className="text-xs font-semibold text-ink mb-1.5">Why are you cancelling?</p>
      <div className="space-y-1.5">
        {list.map((reason) => {
          const on = value === reason;
          return (
            <label
              key={reason}
              className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 cursor-pointer text-xs ${
                on ? "border-primary bg-primary/5 font-semibold text-ink" : "border-border text-ink/80 hover:border-ink/40"
              }`}
            >
              <input
                type="radio"
                name="cancel-reason"
                className="accent-primary w-4 h-4"
                checked={on}
                onChange={() => onChange(reason, "")}
              />
              {reason}
            </label>
          );
        })}
      </div>
      {value && isOtherReason(value) && (
        <textarea
          className="mt-2 w-full rounded-lg border border-border p-2 text-xs"
          rows={2}
          maxLength={120}
          placeholder="Tell us more (optional)"
          value={detail}
          onChange={(e) => onChange(value, e.target.value)}
        />
      )}
    </div>
  );
}
