import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react'

function LegalWrapper({ title, subtitle, icon: Icon, onBack, children }) {
  return (
    <section className="mx-auto max-w-4xl pb-14 pt-10 sm:pt-14">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 transition hover:text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:text-white"
      >
        <ArrowLeft size={14} />
        Back to Home
      </button>

      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10 dark:border-white/10 dark:bg-white/[0.04]">
        <div className="flex items-center gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-violet-600 to-blue-600 text-white shadow-md">
            <Icon size={22} />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">{title}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
          </div>
        </div>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {children}
        </div>
      </div>
    </section>
  )
}

export function PrivacyPolicyPage({ onBack }) {
  return (
    <LegalWrapper
      title="Privacy Policy"
      subtitle="Effective Date: December 2026 • VideoDropper"
      icon={ShieldCheck}
      onBack={onBack}
    >
      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          1. Information We Process
        </h2>
        <p className="mt-1.5">
          VideoDropper only processes public media URLs or public usernames you choose to submit so
          the requested media preview or file download can be prepared. We do not ask for or store
          third-party social account passwords.
        </p>
      </div>

      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          2. Temporary Processing Files
        </h2>
        <p className="mt-1.5">
          When media streams require server-side merging or quality conversion, temporary files are
          written briefly on the server and deleted automatically right after delivery or within
          periodic cleanup cycles.
        </p>
      </div>

      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          3. Cookies &amp; Browser Storage
        </h2>
        <p className="mt-1.5">
          Recent link history and dark/light theme preferences are stored locally in your browser
          via LocalStorage and can be cleared anytime. We also use a first-party visitor cookie
          (<code>vd_visitor</code>) solely to count anonymous unique visits, with an opt-out option
          in the cookie notice.
        </p>
      </div>

      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          4. Third-Party Platforms
        </h2>
        <p className="mt-1.5">
          Media files and metadata originate from public third-party platforms. Your use of content
          downloaded from those platforms remains subject to their respective privacy policies and
          terms.
        </p>
      </div>

      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">5. Contact</h2>
        <p className="mt-1.5">
          For privacy questions or takedown requests, contact{' '}
          <a
            href="mailto:arunkahar09@gmail.com"
            className="font-semibold text-violet-600 hover:underline dark:text-violet-400"
          >
            arunkahar09@gmail.com
          </a>
          .
        </p>
      </div>
    </LegalWrapper>
  )
}

export function TermsOfServicePage({ onBack }) {
  return (
    <LegalWrapper
      title="Terms of Service"
      subtitle="Effective Date: December 2026 • VideoDropper"
      icon={FileText}
      onBack={onBack}
    >
      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          1. Authorized &amp; Public Content Only
        </h2>
        <p className="mt-1.5">
          VideoDropper is intended strictly for downloading publicly accessible media that the
          copyright owner or source platform authorizes. Do not use this tool to bypass DRM,
          private account protections, login walls, or paywalls.
        </p>
      </div>

      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          2. Intellectual Property &amp; User Responsibility
        </h2>
        <p className="mt-1.5">
          All trademarks, videos, audio tracks, and thumbnails remain the property of their
          respective creators and platforms. You are solely responsible for ensuring your use of
          downloaded files complies with applicable copyright laws and platform terms.
        </p>
      </div>

      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          3. Fair Use &amp; Service Availability
        </h2>
        <p className="mt-1.5">
          VideoDropper is provided &ldquo;as is&rdquo; without uptime or availability guarantees.
          Automated abuse or excessive traffic may be rate-limited. Certain platforms may restrict
          automated access at any time.
        </p>
      </div>

      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          4. Contact for Sources, API &amp; Rights Inquiries
        </h2>
        <p className="mt-1.5">
          Questions, API inquiries, or copyright notices may be sent to{' '}
          <a
            href="mailto:arunkahar09@gmail.com"
            className="font-semibold text-violet-600 hover:underline dark:text-violet-400"
          >
            arunkahar09@gmail.com
          </a>
          .
        </p>
      </div>
    </LegalWrapper>
  )
}
