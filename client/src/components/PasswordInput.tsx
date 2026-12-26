import { useState, type ComponentProps } from "react";
import { useT } from "../i18n";

/** Kolom kata sandi/PIN dengan tombol mata di ujung untuk menampilkan atau menyembunyikan isinya. */
export function PasswordInput({ style, wrapperClassName = "", ...props }: Omit<ComponentProps<"input">, "type"> & { wrapperClassName?: string }) {
  const t = useT();
  const [terlihat, setTerlihat] = useState(false);
  const label = t(terlihat ? "auth.hidePw" : "auth.showPw");
  return (
    <span className={`relative block ${wrapperClassName}`}>
      <input {...props} type={terlihat ? "text" : "password"} style={{ ...style, paddingInlineEnd: 44 }} />
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={() => setTerlihat(!terlihat)}
        className="absolute inset-y-0 flex items-center justify-center opacity-70 hover:opacity-100"
        style={{ insetInlineEnd: 0, width: 44 }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {!terlihat && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </span>
  );
}
