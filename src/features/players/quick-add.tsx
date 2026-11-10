"use client";

import { ClipboardList, Plus, UserPlus } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ROLE_OPTIONS } from "@/components/pickers";
import { Button } from "@/components/ui/button";
import { ChoiceTiles, Segmented } from "@/components/ui/choice";
import { Input, Textarea } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import { parseNameList } from "@/data/repositories/players";
import type { PlayerRole } from "@/domain/types";
import { plural } from "@/lib/utils";

/**
 * The only typing in the player flow: a name. Press Enter to add, focus stays
 * in the box so you can rattle off a whole squad.
 */
export function QuickAddBar({
  onAdd,
  placeholder = "Type a player name and press Enter",
  onPasteList,
}: {
  onAdd: (name: string, role: PlayerRole) => Promise<void> | void;
  placeholder?: string;
  onPasteList?: () => void;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<PlayerRole>("allrounder");
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();

  async function submit() {
    const n = name.trim();
    if (!n) return;
    await onAdd(n, role);
    setName("");
    inputRef.current?.focus();
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-3xl border border-border bg-surface p-3 shadow-card sm:p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex gap-2">
        <label htmlFor={id} className="sr-only">
          New player name
        </label>
        <div className="relative flex-1">
          <UserPlus className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            id={id}
            ref={inputRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={placeholder}
            autoComplete="off"
            enterKeyHint="done"
            className="pl-11"
          />
        </div>
        <Button type="submit" size="icon" className="size-12" aria-label="Add player" disabled={!name.trim()}>
          <Plus className="size-6" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Role for new players" value={role} onChange={setRole} options={ROLE_OPTIONS} compact />
        {onPasteList && (
          <Button variant="ghost" size="sm" onClick={onPasteList}>
            <ClipboardList className="size-4" /> Paste a list
          </Button>
        )}
      </div>
    </form>
  );
}

/** Paste a list of names (from WhatsApp, Excel, etc.) and add them all at once. */
export function BulkAddModal({
  open,
  onOpenChange,
  onSubmit,
  title = "Paste a list of players",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (names: string[], role: PlayerRole) => Promise<void> | void;
  title?: string;
}) {
  const [text, setText] = useState("");
  const [role, setRole] = useState<PlayerRole>("allrounder");
  const names = parseNameList(text);

  async function submit() {
    if (names.length === 0) return;
    await onSubmit(names, role);
    setText("");
    onOpenChange(false);
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description="One name per line, or separated by commas. Numbers and bullets are removed for you."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={names.length === 0}>
            <UserPlus className="size-5" /> Add {names.length > 0 ? plural(names.length, "player") : "players"}
          </Button>
        </>
      }
    >
      <Textarea
        aria-label="Player names"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"1. Kusal Mendis\n2. Pathum Nissanka\n3. Wanindu Hasaranga"}
        autoFocus
      />
      {names.length > 0 && (
        <ul className="mt-3 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto" aria-label="Names found">
          {names.map((n) => (
            <li key={n} className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary-soft-foreground">
              {n}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-5 mb-2 text-sm font-semibold">Role for everyone (you can change each later)</p>
      <ChoiceTiles label="Role" value={role} onChange={setRole} options={ROLE_OPTIONS} size="sm" />
    </Modal>
  );
}
