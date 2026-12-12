"use client";

import { Check } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { TEAM_COLOURS } from "@/lib/palette";

/** Tap a swatch to choose a team colour (radio group: arrow keys work). */
export function ColourSwatches({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  return (
    <RadioGroup.Root aria-label="Team colour" value={value} onValueChange={onChange} className="flex flex-wrap gap-2">
      {TEAM_COLOURS.map((c) => (
        <RadioGroup.Item
          key={c.key}
          value={c.key}
          aria-label={c.name}
          title={c.name}
          className="grid size-12 place-items-center rounded-full ring-1 ring-black/10 transition data-[state=checked]:ring-4 data-[state=checked]:ring-foreground/70"
          style={{ backgroundColor: c.bg, color: c.fg }}
        >
          <RadioGroup.Indicator>
            <Check className="size-5" strokeWidth={3} />
          </RadioGroup.Indicator>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
