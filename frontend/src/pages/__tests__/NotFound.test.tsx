import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import NotFound from "../NotFound";
import { renderWithRouter } from "../../test/test-utils";

describe("NotFound", () => {
  it("renders the 404 page", () => {
    renderWithRouter(<NotFound />);
    expect(screen.getByText(/Page Not Found/i)).toBeInTheDocument();
  });
});
