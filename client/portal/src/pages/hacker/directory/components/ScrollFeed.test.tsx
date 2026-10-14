import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { DirectoryMember } from "../types";
import { ScrollFeed } from "./ScrollFeed";

vi.mock("../api", () => ({}));

const bo: DirectoryMember = {
  user_id: "bo",
  first_name: "Bo",
  role: "hacker",
  company: null,
  display_name: null,
  pronouns: null,
  title: null,
  icebreaker_question: null,
  icebreaker_answer: null,
  skills: [],
  interests: [],
  pace: null,
  teammates_wanted: null,
  contacts: [],
  discord: null,
  hidden: false,
  connection: null,
  photo_url: null,
  hidden_by_self: false,
};

function swipe(dx: number, dy: number) {
  render(
    <MemoryRouter>
      <ScrollFeed
        items={[{ member: bo }]}
        userId="me"
        organizer={false}
        connectBlock={null}
      />
    </MemoryRouter>,
  );
  const card = screen.getByText("Bo").closest(".polaroid")!.parentElement!;
  fireEvent.pointerDown(card, { clientX: 0, clientY: 0 });
  fireEvent.pointerMove(card, { clientX: dx, clientY: dy });
  fireEvent.pointerUp(card);
}

describe("ScrollFeed", () => {
  it("opens the note and connect sheet on a swipe right", () => {
    swipe(120, 10);
    expect(screen.getByLabelText("Note")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect" })).toBeInTheDocument();
  });

  it("opens the card on a tap", () => {
    swipe(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "See Bo's card" }));
    expect(screen.getByLabelText("Note")).toBeInTheDocument();
  });

  it("ignores a short drag", () => {
    swipe(40, 0);
    expect(screen.queryByLabelText("Note")).not.toBeInTheDocument();
  });
});
