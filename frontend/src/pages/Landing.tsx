import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  SignedIn,
  SignedOut,
  SignInButton,
  SignUpButton,
  UserButton,
  useAuth,
  useUser,
} from "@clerk/clerk-react";
import { upsertUser } from "../lib/api";
import "../styles/landing.css";

const featureList = [
  {
    icon: "⚡",
    title: "Instant messaging",
    description: "Send messages and files instantly with a modern chat experience.",
  },
  {
    icon: "👥",
    title: "Group conversations",
    description: "Create group rooms for teams, events, or communities.",
  },
  {
    icon: "📁",
    title: "Smart attachments",
    description: "Share images, documents, and videos without friction.",
  },
  {
    icon: "🔐",
    title: "Secure login",
    description: "Guaranteed secure authentication powered by Clerk.",
  },
];

function Landing() {
  const { isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const navigate = useNavigate();

  useEffect(() => {
    if (isSignedIn) {
      navigate("/app/conversations");
    }
  }, [isSignedIn, navigate]);

  useEffect(() => {
    const syncUser = async () => {
      if (!isSignedIn || !user?.id) return;

      try {
        const token = await getToken();
        await upsertUser(
          {
            id: user.id,
            email: user.primaryEmailAddress?.emailAddress ?? null,
            name: user.fullName ?? user.username ?? "User",
            imageUrl: user.imageUrl,
          },
          token,
        );
      } catch (error) {
        console.error("Failed to sync user", error);
      }
    };

    void syncUser();
  }, [getToken, isSignedIn, user?.id, user?.fullName, user?.username, user?.imageUrl, user?.primaryEmailAddress?.emailAddress]);

  return (
    <div className="landing-container">
      <nav className="navbar">
        <div>
          <p className="eyebrow">Chat App</p>
          <h1 className="logo">Connect. Collaborate. Chat.</h1>
        </div>

        <div className="navbar-actions">
          <SignedOut>
            <SignInButton mode="modal">
              <button className="btn-outline">Sign In</button>
            </SignInButton>
            <SignUpButton mode="modal">
              <button className="btn-primary">Sign Up</button>
            </SignUpButton>
          </SignedOut>
          <SignedIn>
            <UserButton afterSignOutUrl="/" />
          </SignedIn>
        </div>
      </nav>

      <section className="hero">
        <div className="hero-copy">
          <span className="hero-pill">Modern chat for teams and communities</span>
          <h2>Fast, secure messaging that keeps your conversations moving.</h2>
          <p>
            Build rich group chats, share files, and keep every conversation organized
            in one place. Experience smooth chat performance powered by modern web
            technologies.
          </p>

          <div className="hero-actions">
            <SignedOut>
              <SignUpButton mode="modal">
                <button className="btn-hero">Start chatting</button>
              </SignUpButton>
            </SignedOut>
            <SignedIn>
              <button className="btn-hero" onClick={() => navigate("/app/conversations")}>Open your chats</button>
            </SignedIn>
          </div>
        </div>

        <div className="hero-visual">
          <div className="hero-chat-preview">
            <div className="hero-chat-preview__messages">
              <div className="hero-chat-preview__message hero-chat-preview__message--incoming">
                <span>Jess • 2 min ago</span>
                <div className="hero-chat-preview__bubble">
                  Hey team, the new design is ready for review.
                </div>
              </div>
              <div className="hero-chat-preview__message hero-chat-preview__message--outgoing">
                <span>You • now</span>
                <div className="hero-chat-preview__bubble">
                  Looks great! Can we ship this by Friday?
                </div>
              </div>
              <div className="hero-chat-preview__message hero-chat-preview__message--incoming">
                <span>Sam • now</span>
                <div className="hero-chat-preview__bubble">
                  Yes. I’ll add the final assets today.
                </div>
              </div>
            </div>
            <div className="hero-chat-preview__footer">
              <div className="hero-chat-preview__input">Type a message...</div>
            </div>
          </div>
        </div>
      </section>

      <section className="features">
        <div className="section-heading">
          <p className="eyebrow">Built for better chats</p>
          <h3>Everything you need to stay connected.</h3>
        </div>

        <div className="feature-grid">
          {featureList.map((feature) => (
            <article className="feature-card" key={feature.title}>
              <div className="feature-icon">{feature.icon}</div>
              <h4>{feature.title}</h4>
              <p>{feature.description}</p>
            </article>
          ))}
        </div>
      </section>

      <footer className="footer">
        <p>© {new Date().getFullYear()} Chat App</p>
      </footer>
    </div>
  );
}

export default Landing;

