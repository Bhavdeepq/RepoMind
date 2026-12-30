import Link from "next/link";

export default function PrivacyPage() {
  return (
    <div className="surface dark">
      <main className="wrap dashboard" style={{ maxWidth: 740 }}>
        <p className="eyebrow">RepoMind · Privacy Policy</p>
        <h1>Privacy Policy</h1>
        <p>
          RepoMind is a read-only codebase intelligence and dependency mapping
          application for public GitHub repositories.
        </p>
        <h2>1. Information We Collect</h2>
        <p>
          When you sign in with Google, RepoMind stores your Google account
          identifier (`sub`) and email address solely to create and isolate your
          personal workspace so only you can view, import, and delete your
          indexed repositories.
        </p>
        <h2>2. Source Code &amp; AI Queries</h2>
        <p>
          RepoMind only indexes public GitHub repositories you choose to import.
          Questions you ask in chat send only short relevant source excerpts to
          the configured language model to generate answers.
        </p>
        <h2>3. Deletion</h2>
        <p>
          You can delete any indexed repository or clear your saved chat history
          at any time from your workspace.
        </p>
        <div className="actions">
          <Link className="outline" href="/">
            Return to RepoMind
          </Link>
        </div>
      </main>
    </div>
  );
}
