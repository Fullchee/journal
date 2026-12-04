import {
  LEVELS,
  doingSpan,
  draftOf,
  patchForFields,
  blankCheckIn,
  instantOfWhen,
  whenOf,
  zoneOf,
  type CheckIn,
  type CheckInDraft,
  type CheckInPatch,
  type EditField,
  type LogEntry,
  type PartRef,
  type Zone,
} from "@/core";
import * as React from "react";
import { View } from "react-native";

import { Button } from "./button";
import { CheckInFields, TimeInput, type NewPartSlot } from "./check-in-fields";
import { Text } from "./text";
import { ZonePlates } from "./zone-plates";

// The zone is picked on the plates, so the details hold the rest; Tense, Low and Tired are hardest to gauge, so last.
const DETAILS: EditField[] = ["place", "doing", "feelings", "note", "tense", "low", "tired"];

const levelName = (score: number) =>
  `${zoneOf(score)} (${LEVELS.find((l) => l.score === score)?.half})`;

// The just-saved Check-in as the card knows it: the id its details save against, and its fields so far.
interface Open {
  id: string;
  saved: CheckIn;
  draft: CheckInDraft;
}

const opened = (id: string, score: number, checkedInAt: string): Open => {
  const saved = blankCheckIn(score, checkedInAt);

  return { id, saved, draft: draftOf(saved) };
};

// `when` is null for "Now".
const checkedInAtOf = (when: string | null) =>
  when === null ? new Date().toISOString() : instantOfWhen(when);

interface CheckInCardProps {
  /** Place options for the details, the defaults plus past places. */
  places: string[];
  /** Habit names offered for "What were you doing?" at a place. */
  habitNames: (place: string) => string[];
  /** IFS Parts offered for "What does it feel like?", by name. */
  partNames: PartRef[];
  /** "New part…" under "Who else is present?"; left out offline. */
  newPart?: NewPartSlot | undefined;
  /** Saves (or queues) a new Check-in at `checkedInAt` and returns the id its details save against. */
  onCheckIn: (score: number, checkedInAt: string) => string;
  onUpdate: (checkIn: string, patch: CheckInPatch) => void;
  /** "What were you doing?" also goes to the log box, with the times it started and ended. */
  onDoingSent?: (text: string, span: LogEntry) => void;
  /** The Place guess for a Check-in at `at`; left out offline. */
  guessPlace?: (at: string) => Promise<string | null>;
  /** The zone the Android widget asked for (`?zone=`); its plate stays marked until a half is picked. */
  zone?: Zone;
  offline?: boolean;
  /** Opens on a Check-in's details as though `score` had just been tapped. */
  defaultOpen?: { id: string; score: number };
}

// The Storm to Sun capture: four zone plates of two halves each, then optional details.
function CheckInCard({
  places,
  habitNames,
  partNames,
  newPart,
  onCheckIn,
  onUpdate,
  onDoingSent,
  guessPlace,
  zone,
  offline = false,
  defaultOpen,
}: CheckInCardProps) {
  const [open, setOpen] = React.useState<Open | null>(() =>
    defaultOpen ? opened(defaultOpen.id, defaultOpen.score, new Date().toISOString()) : null,
  );

  // The Check-in's time as picked, or null for now; it applies to the next tap and to the open Check-in's details.
  const [when, setWhen] = React.useState<string | null>(null);
  const [marked, setMarked] = React.useState(zone);
  const [status, setStatus] = React.useState("");

  // The Check-ins whose place the owner touched in the details; a guess never replaces that.
  const placePickedRef = React.useRef(new Set<string>());

  // Saved as soon as it lands, so "Not now" or leaving keeps it.
  const guess = async (id: string, at: string) => {
    const place = await guessPlace?.(at);

    if (place === undefined || place === null || place === "" || placePickedRef.current.has(id))
      return;
    onUpdate(id, { place });
    setOpen((o) =>
      o?.id === id ? { ...o, saved: { ...o.saved, place }, draft: { ...o.draft, place } } : o,
    );
  };

  // A second tap corrects the open Check-in rather than logging another.
  const pick = (score: number) => {
    setMarked(undefined);

    if (open) {
      if (open.saved.score === score) return;
      onUpdate(open.id, { score });
      setOpen({ ...open, saved: { ...open.saved, score }, draft: { ...open.draft, score } });
      setStatus(`Changed to ${levelName(score)}.`);

      return;
    }

    const checkedInAt = checkedInAtOf(when);
    const next = opened(onCheckIn(score, checkedInAt), score, checkedInAt);

    setOpen(next);
    setStatus(`Saved ${levelName(score)}.`);
    void guess(next.id, next.saved.checkedInAt);
  };

  const close = (message: string) => {
    setOpen(null);
    setWhen(null);
    setStatus(message);
  };

  // A time changed after the tap moves the open Check-in when its details are saved.
  const saveDetails = (o: Open) => {
    const patch = patchForFields(["time", ...DETAILS], o.saved, {
      ...o.draft,
      when: when ?? o.draft.when,
    });

    if (Object.keys(patch).length > 0) onUpdate(o.id, patch);

    if (patch.doing !== undefined && patch.doing !== "")
      onDoingSent?.(patch.doing, doingSpan({ ...o.draft, when: when ?? o.draft.when }));
    close("Saved.");
  };

  return (
    <View className="gap-4 rounded-md border border-border bg-card p-4">
      <Text aria-level={2} variant="headline">
        How&apos;s the weather?
      </Text>
      <View role="group" aria-label="When?" className="gap-2">
        {when === null ? (
          <View className="flex-row items-center gap-2">
            <Text variant="muted">When?</Text>
            <Button
              size="sm"
              variant="outline"
              className="min-h-12"
              accessibilityLabel="Now, change the time"
              onPress={() => setWhen(whenOf(new Date()))}
            >
              <Text>Now</Text>
            </Button>
          </View>
        ) : (
          <>
            <Text variant="muted">When?</Text>
            <TimeInput when={when} onChange={setWhen} />
          </>
        )}
      </View>
      <ZonePlates picked={open?.saved.score} marked={marked} onPick={pick} />
      {offline && (
        <Text variant="muted">Offline: Check-ins save when you&apos;re back online.</Text>
      )}
      {status === "" ? null : <Text aria-live="polite">{status}</Text>}
      {open && (
        <View className="gap-4">
          <Text aria-level={3} variant="title">
            Add details <Text variant="muted">(all optional)</Text>
          </Text>
          <CheckInFields
            fields={DETAILS}
            draft={open.draft}
            places={places}
            habitNames={habitNames}
            partNames={partNames}
            newPart={newPart}
            logsDoing={onDoingSent !== undefined}
            onChange={(draft) => {
              if (draft.place !== open.draft.place) placePickedRef.current.add(open.id);
              setOpen({ ...open, draft });
            }}
          />
          <View className="flex-row flex-wrap gap-2">
            <Button className="min-h-12" onPress={() => saveDetails(open)}>
              <Text>Save details</Text>
            </Button>
            {/* "Skip" belongs to Habits; the Check-in is already saved, so this only leaves the details empty. */}
            <Button variant="outline" className="min-h-12" onPress={() => close("")}>
              <Text>Not now</Text>
            </Button>
          </View>
        </View>
      )}
    </View>
  );
}

export { CheckInCard };

export type { CheckInCardProps };
