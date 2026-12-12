"use client";

import { Check, Copy, MessageCircle, Share2 } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const subscribe = () => () => {};
const canShareNow = () => typeof navigator !== "undefined" && typeof navigator.share === "function";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Old phones / plain-HTTP: fall back to a hidden textarea.
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * Shows a message (e.g. an invite link) with big Copy, WhatsApp and Share buttons.
 * `copyValue` is what Copy puts on the clipboard (defaults to the whole message).
 */
export function ShareBox({ message, display, copyValue, title }: { message: string; display: string; copyValue?: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const canShare = useSyncExternalStore(subscribe, canShareNow, () => false);

  async function copy() {
    if (await copyText(copyValue ?? message)) {
      setCopied(true);
      toast.success("Copied");
      setTimeout(() => setCopied(false), 2500);
    } else {
      toast.error("Couldn't copy. Press and hold the text to copy it.");
    }
  }

  async function share() {
    try {
      await navigator.share({ title, text: message });
    } catch {
      /* closed the share sheet */
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="rounded-2xl border border-border bg-surface-muted p-3 font-mono text-sm break-all whitespace-pre-wrap select-all">{display}</p>
      <Button size="lg" onClick={copy}>
        {copied ? <Check className="size-5" /> : <Copy className="size-5" />}
        {copied ? "Copied" : "Copy"}
      </Button>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-14 items-center justify-center gap-2.5 rounded-2xl bg-[#1f8f4e] px-6 text-base font-medium text-white shadow-sm transition hover:brightness-110 active:scale-[0.97]"
      >
        <MessageCircle className="size-5" />
        Share on WhatsApp
      </a>
      {canShare && (
        <Button size="lg" variant="outline" onClick={share}>
          <Share2 className="size-5" />
          Share another way
        </Button>
      )}
    </div>
  );
}
