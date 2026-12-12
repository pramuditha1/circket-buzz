"use client";

import { ClipboardPaste, Plus, UserRoundPlus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldLabel, Input, Textarea } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";

export interface QuickAddOther {
  id: string;
  name: string;
  teamId: string | null;
  teamName: string | null;
}

/** Split pasted text (one per line, or comma separated) into unique names; strips "1." / "-" bullets. */
export function parseNames(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\n,;]+/)) {
    const name = raw
      .replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "")
      .replace(/\s+/g, " ")
      .trim();
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}

/**
 * Type a name + Enter to add a player. Shows players from other teams whose names match
 * (so "Move here" is one tap), plus "Paste a list" and "Guest player" for match day.
 */
export function QuickAddBar({
  teamName,
  others,
  disabled,
  onAdd,
  onAddMany,
  onAddGuest,
  onPickOther,
}: {
  teamName: string;
  others: QuickAddOther[];
  disabled?: boolean;
  /** Return true when the name was taken (the box is then cleared). */
  onAdd: (name: string) => boolean;
  onAddMany: (names: string[]) => void;
  onAddGuest: (name: string) => void;
  onPickOther: (p: QuickAddOther) => void;
}) {
  const [name, setName] = useState("");
  const [pasting, setPasting] = useState(false);
  const [guest, setGuest] = useState(false);

  const q = name.trim().toLowerCase();
  const matches = q.length >= 2 ? others.filter((o) => o.name.toLowerCase().includes(q)).slice(0, 3) : [];

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (onAdd(name)) setName("");
  }

  return (
    <>
      <form onSubmit={submit}>
        <FieldLabel htmlFor="quick-add">Add a player to {teamName}</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="quick-add"
            placeholder="Type a name, press Enter"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            autoCapitalize="words"
            enterKeyHint="enter"
          />
          <Button type="submit" size="icon" className="size-12" aria-label="Add player" disabled={disabled || !name.trim()}>
            <Plus className="size-6" />
          </Button>
        </div>
      </form>

      {matches.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1" aria-label="Players with a similar name">
          {matches.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => {
                  onPickOther(m);
                  setName("");
                }}
                className="flex min-h-12 w-full items-center gap-2 rounded-xl bg-surface-muted px-3 text-left text-[15px] hover:brightness-95"
              >
                <span className="min-w-0 flex-1 truncate">
                  <strong className="font-semibold">{m.name}</strong>
                  <span className="text-muted-foreground"> · {m.teamName ?? "no team"}</span>
                </span>
                <span className="shrink-0 font-semibold text-primary">{m.teamId ? "Move here" : "Add here"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="soft" onClick={() => setPasting(true)} className="h-12">
          <ClipboardPaste className="size-4" />
          Paste a list
        </Button>
        <Button variant="soft" onClick={() => setGuest(true)} className="h-12">
          <UserRoundPlus className="size-4" />
          Guest player
        </Button>
      </div>

      <BulkAddModal
        open={pasting}
        onOpenChange={setPasting}
        teamName={teamName}
        onAdd={(names) => {
          onAddMany(names);
          setPasting(false);
        }}
      />
      <GuestModal
        open={guest}
        onOpenChange={setGuest}
        teamName={teamName}
        onAdd={(n) => {
          onAddGuest(n);
          setGuest(false);
        }}
      />
    </>
  );
}

export function BulkAddModal({
  open,
  onOpenChange,
  teamName,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  teamName: string;
  onAdd: (names: string[]) => void;
}) {
  const [text, setText] = useState("");
  const names = parseNames(text);
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Paste a list of names"
      description={`One name per line (or separated by commas). They all join ${teamName}.`}
      footer={
        <Button
          size="lg"
          className="w-full"
          disabled={names.length === 0}
          onClick={() => {
            onAdd(names);
            setText("");
          }}
        >
          {names.length === 0 ? "Add players" : `Add ${names.length === 1 ? "1 player" : `${names.length} players`}`}
        </Button>
      }
    >
      <Textarea
        aria-label="Player names"
        placeholder={"Kasun\nNimal\nThanura"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="min-h-56"
        autoFocus
      />
    </Modal>
  );
}

function GuestModal({
  open,
  onOpenChange,
  teamName,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  teamName: string;
  onAdd: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return;
    onAdd(n);
    setName("");
  };
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Add a guest player"
      description={`Someone playing for ${teamName} today who is not on the list. Marked as “Guest”.`}
      footer={
        <Button size="lg" className="w-full" disabled={!name.trim()} onClick={() => submit()}>
          Add guest
        </Button>
      }
    >
      <form onSubmit={submit}>
        <FieldLabel htmlFor="guest-name">Name</FieldLabel>
        <Input id="guest-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="words" autoFocus />
      </form>
    </Modal>
  );
}
