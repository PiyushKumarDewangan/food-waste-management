import React from "react";
import { Link } from "react-router-dom";

const features = [
  {
    emoji: "🔒",
    title: "Role-Based Portals & Verification",
    description:
      "Dedicated dashboards for Donors, Receivers, Volunteers, and Admins with document verification and secure JWT authentication.",
    iconBg: "bg-[#D7EEDB]",
    accent: "text-[#2E7D32]",
  },
  {
    emoji: "📦",
    title: "Food Donation Management",
    description:
      "Intuitive donor dashboard to list, track, and manage surplus food with categories, serving counts, and expiry windows.",
    iconBg: "bg-[#FFE7C2]",
    accent: "text-[#E68A2E]",
  },
  {
    emoji: "🧺",
    title: "Smart Browse & Basket Requests",
    description:
      "Verified NGOs filter nearby food donations, add multiple items to a request basket, and track approval status in real time.",
    iconBg: "bg-[#D7EEDB]",
    accent: "text-[#2E7D32]",
  },
  {
    emoji: "🚚",
    title: "Volunteer Dispatch & Live Map",
    description:
      "Volunteers accept nearby pickups based on transport type and availability, with live map routing and verified handoffs.",
    iconBg: "bg-[#FFE7C2]",
    accent: "text-[#E68A2E]",
  },
  {
    emoji: "📊",
    title: "Impact & History Insights",
    description:
      "Visual summaries of meals shared, completed exchanges, and delivery history across donor, receiver, and volunteer portals.",
    iconBg: "bg-[#D7EEDB]",
    accent: "text-[#2E7D32]",
  },
  {
    emoji: "⚙️",
    title: "Admin Verification & Control",
    description:
      "Full platform oversight — verify receiver documents, monitor listings and deliveries, and review user reports.",
    iconBg: "bg-[#FFE7C2]",
    accent: "text-[#E68A2E]",
  },
];

const Features = () => {
  return (
    <section className="bg-[#F8FAF7] py-16 sm:py-20 md:py-24 px-6 sm:px-10 lg:px-16">
      <div className="max-w-6xl mx-auto text-center">
        {/* Eyebrow */}
        <p className="text-sm font-semibold tracking-widest text-[#66BB6A] uppercase mb-3">
          Capabilities
        </p>

        {/* Heading */}
        <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold text-[#1B2A20] mb-4">
          Everything You Need
        </h2>

        {/* Supporting text */}
        <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto mb-12 sm:mb-16">
          A complete suite of tools built to make food donation seamless,
          transparent, and impactful.
        </p>

        {/* Feature cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 text-left">
          {features.map((feature) => (
            <div
              key={feature.title}
              className="bg-white rounded-3xl p-8 border border-slate-100 shadow-sm hover:shadow-md transition-shadow duration-300 flex flex-col h-full"
            >
              <div
                className={`${feature.iconBg} w-14 h-14 rounded-2xl flex items-center justify-center text-2xl mb-6`}
              >
                <span role="img" aria-label={feature.title}>
                  {feature.emoji}
                </span>
              </div>

              <h3 className="text-lg sm:text-xl font-bold text-[#1B2A20] mb-3">
                {feature.title}
              </h3>

              <p className="text-slate-600 text-sm sm:text-base leading-relaxed mb-6 grow">
                {feature.description}
              </p>

              {/* <Link
                to="/register/account"
                className={`inline-flex items-center gap-2 text-sm font-semibold ${feature.accent} hover:gap-3 transition-all duration-200`}
              >
                Get started
                <span aria-hidden="true">→</span>
              </Link> */}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default Features;
