import React from "react";
import { Link } from "react-router-dom";

const footerColumns = [
  {
    title: "Platform",
    links: [
      { label: "Home", href: "#home" },
      { label: "Why FoodShare", href: "#about" },
      { label: "How It Works", href: "#how-it-works" },
      { label: "Features", href: "#features" },
    ],
  },
  {
    title: "Get Started",
    links: [
      { label: "Donate Food", to: "/register/account" },
      { label: "Request Food (NGO)", to: "/register/account" },
      { label: "Volunteer With Us", to: "/register/account" },
      { label: "Choose Your Role", href: "#get-started" },
    ],
  },
  {
    title: "Account & Portals",
    links: [
      { label: "Sign In", to: "/login" },
      { label: "Create Account", to: "/register/account" },
      { label: "Forgot Password", to: "/forgot-password" },
    ],
  },
];

const roleBadges = ["Donors", "Verified NGOs", "Volunteers"];

const bottomQuickLinks = [
  { label: "About", href: "#about" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Features", href: "#features" },
];

const Footer = () => {
  const year = new Date().getFullYear();

  return (
    <footer className="w-full bg-[#0F172A]">
      {/* Top accent line consistent with FoodShare green */}
      <div className="h-1 w-full bg-linear-to-r from-[#2E7D32] via-[#66BB6A] to-[#2E7D32]" />

      <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-10 pt-8 pb-5 sm:pt-10 sm:pb-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1fr] gap-8 sm:gap-10 lg:gap-8">
          {/* Brand column */}
          <div className="lg:col-span-1 lg:pr-6">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2E7D32] text-white">
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M11 20A7 7 0 0 1 4 13c0-4 3-9 8-11 5 2 8 7 8 11a7 7 0 0 1-7 7c-1 0-2-.5-2-2z" />
                </svg>
              </span>
              <span className="font-[Poppins] text-lg font-bold text-white">
                Food<span className="text-[#66BB6A]">Share</span>
              </span>
            </div>
            <p className="mt-3 text-sm text-slate-400 leading-relaxed max-w-xs">
              Connecting surplus food donors, verified NGOs, and local
              volunteers to reduce food waste and feed communities.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {roleBadges.map((badge) => (
                <span
                  key={badge}
                  className="inline-flex items-center rounded-full bg-white/5 border border-white/10 px-3 py-1 text-xs font-medium text-slate-300"
                >
                  {badge}
                </span>
              ))}
            </div>
          </div>

          {/* Link columns */}
          {footerColumns.map((column) => (
            <div key={column.title}>
              <h3 className="font-[Poppins] text-sm font-semibold text-white uppercase tracking-wide">
                {column.title}
              </h3>
              <ul className="mt-3 space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.label}>
                    {link.to ? (
                      <Link
                        to={link.to}
                        className="text-sm text-slate-400 hover:text-[#66BB6A] transition-colors duration-200"
                      >
                        {link.label}
                      </Link>
                    ) : (
                      <a
                        href={link.href}
                        className="text-sm text-slate-400 hover:text-[#66BB6A] transition-colors duration-200"
                      >
                        {link.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Divider */}
        <div className="mt-7 sm:mt-8 border-t border-white/10" />

        {/* Bottom bar */}
        <div className="mt-4 flex flex-col-reverse sm:flex-row items-center justify-between gap-3 text-sm text-slate-500">
          <p className="text-center sm:text-left">
            © {year} FoodShare. Built with{" "}
            <span className="text-[#66BB6A]">♥</span> to reduce food waste.
          </p>
          <div className="flex items-center gap-5">
            {bottomQuickLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                className="hover:text-[#66BB6A] transition-colors duration-200"
              >
                {link.label}
              </a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
