import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SponsorTierBadge } from "./SponsorTierBadge";

describe("SponsorTierBadge", () => {
  it.each([
    ["Title", "Title sponsor"],
    ["Silver", "Silver sponsor"],
    ["Other Sponsors", "Sponsor"],
    ["Also Thanking", "Supporter"],
    ["Community", "Community"],
  ])("labels %s as %s", (tier, label) => {
    render(<SponsorTierBadge tier={tier} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("renders nothing without a tier", () => {
    const { container } = render(<SponsorTierBadge tier="  " />);
    expect(container).toBeEmptyDOMElement();
  });
});
