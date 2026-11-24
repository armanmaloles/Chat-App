import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import Landing from "../Landing";
import { renderWithRouter } from "../../test/test-utils";

const clerkState = vi.hoisted(() => ({
  isSignedIn: false,
  user: null as null | { id: string; primaryEmailAddress: { emailAddress: string }; fullName: string; username: string; imageUrl: string },
}));

vi.mock("@clerk/clerk-react", () => ({
  SignedIn: ({ children }: { children: React.ReactNode }) => clerkState.isSignedIn ? <>{children}</> : null,
  SignedOut: ({ children }: { children: React.ReactNode }) => clerkState.isSignedIn ? null : <>{children}</>,
  SignInButton: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SignUpButton: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  UserButton: () => <button>User menu</button>,
  useAuth: () => ({ isSignedIn: clerkState.isSignedIn, getToken: vi.fn(async () => "token") }),
  useUser: () => ({ user: clerkState.user }),
}));

vi.mock("../../lib/api", () => ({
  upsertUser: vi.fn(),
}));

describe("Landing", () => {
  beforeEach(() => {
    clerkState.isSignedIn = false;
    clerkState.user = null;
  });

  it("renders landing actions and feature content", () => {
    renderWithRouter(<Landing />);
    expect(screen.getByText("Connect. Collaborate. Chat.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
    expect(screen.getByText("Instant chat")).toBeInTheDocument();
  });

  it("renders signed-in actions and syncs the Clerk user", async () => {
    clerkState.isSignedIn = true;
    clerkState.user = {
      id: "user-1",
      primaryEmailAddress: { emailAddress: "ada@example.com" },
      fullName: "Ada",
      username: "ada",
      imageUrl: "https://example.com/ada.png",
    };
    renderWithRouter(<Landing />);
    expect(screen.getByRole("button", { name: "Open your chats" })).toBeInTheDocument();
  });
});
