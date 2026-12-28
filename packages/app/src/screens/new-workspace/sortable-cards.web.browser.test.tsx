import React, { act, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Pressable, Text, View } from "react-native";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SortableCards } from "./sortable-cards.web";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const GRID = { flexDirection: "row", flexWrap: "wrap", width: 300 } as const;
const CELL = { width: 100, height: 50 } as const;

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let pressed: string[] = [];

beforeEach(() => {
  pressed = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

function cardId(id: string) {
  return id;
}

function Card({ id }: { id: string }) {
  const handlePress = useCallback(() => pressed.push(id), [id]);
  return (
    <Pressable testID="card" onPress={handlePress}>
      <Text>{id}</Text>
    </Pressable>
  );
}

function renderCard(id: string) {
  return <Card id={id} />;
}

function Cards({ disabled }: { disabled: boolean }) {
  const [ids, setIds] = useState(["a", "b", "c", "d"]);
  return (
    <View style={GRID}>
      <SortableCards
        data={ids}
        keyExtractor={cardId}
        renderCard={renderCard}
        layout="grid"
        cellStyle={CELL}
        disabled={disabled}
        onReorder={setIds}
      />
    </View>
  );
}

function cards(): HTMLElement[] {
  return [...(container?.querySelectorAll<HTMLElement>('[data-testid="card"]') ?? [])];
}

function order() {
  return cards().map((card) => card.textContent);
}

function frame() {
  return act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  });
}

/** A mouse press on `from` that moves by the offset, then releases, with the browser's click. */
async function drag(from: number, dx: number, dy: number) {
  const card = cards()[from];
  const { left, top } = card.getBoundingClientRect();
  const start = { bubbles: true, button: 0, clientX: left + 10, clientY: top + 10 };
  const end = { ...start, clientX: start.clientX + dx, clientY: start.clientY + dy };
  act(() => void card.dispatchEvent(new MouseEvent("mousedown", start)));
  // The first move starts the drag; the second is tracked once the cards are measured.
  act(() => void card.dispatchEvent(new MouseEvent("mousemove", end)));
  await frame();
  act(() => void card.dispatchEvent(new MouseEvent("mousemove", end)));
  await frame();
  act(() => {
    card.dispatchEvent(new MouseEvent("mouseup", end));
    card.dispatchEvent(new MouseEvent("click", end));
  });
  await frame();
}

function touch(card: HTMLElement, type: string, dx = 0) {
  const { left, top } = container!.getBoundingClientRect();
  const point = new Touch({
    identifier: 0,
    target: card,
    clientX: left + 10 + dx,
    clientY: top + 10,
  });
  const touches = type === "touchend" ? [] : [point];
  const init = { bubbles: true, cancelable: true, touches, changedTouches: [point] };
  act(() => void card.dispatchEvent(new TouchEvent(type, init)));
}

/** Holds the first card past the drag delay, then optionally gets the browser's long-press menu. */
async function hold({ opensMenu }: { opensMenu: boolean }) {
  const card = cards()[0];
  touch(card, "touchstart");
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 250);
    });
  });
  if (opensMenu) {
    // A card's menu keeps the event to itself, so nothing above the card sees it bubble.
    card.addEventListener("contextmenu", (event) => event.stopPropagation(), { once: true });
    act(() => void card.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })));
    await frame();
  }
  return card;
}

async function slideAndRelease(card: HTMLElement, dx: number) {
  touch(card, "touchmove", dx);
  await frame();
  touch(card, "touchmove", dx);
  await frame();
  touch(card, "touchend", dx);
  await frame();
}

describe("SortableCards", () => {
  it("moves a card along its line without choosing it", async () => {
    act(() => root?.render(<Cards disabled={false} />));
    await drag(0, 200, 0);
    expect(order()).toEqual(["b", "c", "a", "d"]);
    expect(pressed).toEqual([]);
  });

  it("moves a card between lines", async () => {
    act(() => root?.render(<Cards disabled={false} />));
    await drag(3, 0, -50);
    expect(order()).toEqual(["d", "a", "b", "c"]);
  });

  it("still chooses a card on a click that barely moves", async () => {
    act(() => root?.render(<Cards disabled={false} />));
    await drag(1, 2, 0);
    expect(order()).toEqual(["a", "b", "c", "d"]);
    expect(pressed).toEqual(["b"]);
  });

  it("leaves the order alone while disabled", async () => {
    act(() => root?.render(<Cards disabled />));
    await drag(0, 200, 0);
    expect(order()).toEqual(["a", "b", "c", "d"]);
  });

  it("moves a card held by touch", async () => {
    act(() => root?.render(<Cards disabled={false} />));
    await slideAndRelease(await hold({ opensMenu: false }), 200);
    expect(order()).toEqual(["b", "c", "a", "d"]);
  });

  it("puts a held card down when its menu opens", async () => {
    act(() => root?.render(<Cards disabled={false} />));
    await slideAndRelease(await hold({ opensMenu: true }), 200);
    expect(order()).toEqual(["a", "b", "c", "d"]);

    await slideAndRelease(await hold({ opensMenu: false }), 200);
    expect(order()).toEqual(["b", "c", "a", "d"]);
  });
});
