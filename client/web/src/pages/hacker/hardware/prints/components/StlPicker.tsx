import { IconAlertTriangle, IconUpload } from "@tabler/icons-react";
import { useState } from "react";

import { StlViewer } from "@/components/StlViewer";
import {
  bedFit,
  formatSize,
  type PrintBed,
  readStl,
  type Size3,
} from "@/shared/lib/prints";

export interface PickedStl {
  file: File;
  data: ArrayBuffer;
  triangles: number;
  size: Size3;
  /** The preview's first frame, for the print's card; null until drawn. */
  picture: Blob | null;
}

interface StlPickerProps {
  value: PickedStl | null;
  onChange: (picked: PickedStl | null) => void;
  bed: PrintBed;
  maxBytes: number;
}

/**
 * Picks an STL, reads it in the browser, and shows it with its size, so a
 * wrong file or wrong units are caught before a 50 MB upload.
 */
export function StlPicker({ value, onChange, bed, maxBytes }: StlPickerProps) {
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    if (!file.name.toLowerCase().endsWith(".stl")) {
      setError("Pick an .stl file. Export one from your CAD tool.");
      return;
    }
    if (file.size > maxBytes) {
      setError(
        `That file is over ${maxBytes >> 20} MB. Lower the export resolution and try again.`,
      );
      return;
    }
    setReading(true);
    const data = await file.arrayBuffer();
    setReading(false);
    const stl = readStl(data);
    if (!stl) {
      setError("That file isn't a valid STL. Try exporting it again.");
      return;
    }
    onChange({ file, data, ...stl, picture: null });
  };

  const fit = value ? bedFit(value.size, bed) : "fits";

  return (
    <section>
      <h3 className="text-sm font-medium text-ink/65">Your model</h3>
      {value ? (
        <div className="mt-3 space-y-3">
          <StlViewer
            data={value.data}
            label={value.file.name}
            className="h-56"
            onPicture={(picture) => onChange({ ...value, picture })}
          />
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm text-ink">{value.file.name}</p>
              <p className="text-xs font-light text-ink/65 tabular-nums">
                {formatSize(value.size)} ·{" "}
                {(value.file.size / 1024 / 1024).toFixed(1)} MB
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChange(null)}
              className="shrink-0 text-sm font-light text-ink/65 hover:text-ink"
            >
              Change file
            </button>
          </div>
          {fit !== "fits" && (
            <p className="flex gap-2 rounded-lg border border-ink/10 p-3 text-sm font-light text-ink/85">
              <IconAlertTriangle
                className="mt-0.5 size-4 shrink-0 text-ink"
                strokeWidth={1.5}
              />
              {fit === "too_big"
                ? `It's bigger than our printers (${formatSize([bed.x, bed.y, bed.z])}). You can still send it, but the desk may ask you to scale it down or split it.`
                : "It's under a centimetre on every side. If you modelled it in inches, export it in millimetres."}
            </p>
          )}
        </div>
      ) : (
        <label className="relative mt-3 flex h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-ink/20 text-sm font-light text-ink/65 transition-colors hover:border-ink/40 hover:text-ink focus-within:border-ink/40">
          <IconUpload className="size-5" strokeWidth={1.5} />
          {reading ? "Reading the file…" : "Choose or drop an STL"}
          <span className="text-xs text-ink/55">
            Up to {maxBytes >> 20} MB, in millimetres
          </span>
          {/* Covers the box, so a file dropped on it lands in the input. */}
          <input
            type="file"
            accept=".stl,model/stl"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
    </section>
  );
}
