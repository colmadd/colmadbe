/** Default website copy — used when Mongo has no site doc yet, and as seed. */
export type SiteContent = {
  id: "main"
  updatedAt: string
  hero: {
    eyebrow: string
    line1: string
    line2: string
    line3: string
    lead: string
    primaryCta: string
    secondaryCta: string
  }
  homeServices: {
    eyebrow: string
    title: string
    cards: {
      cat: string
      title: string
      text: string
      img: string
      tags: string[]
      accent: string
    }[]
  }
  about: {
    eyebrow: string
    title: string
    p1: string
    p2: string
  }
  testimonials: {
    eyebrow: string
    title: string
    items: { name: string; text: string; stars: number }[]
  }
  cta: {
    eyebrow: string
    titleBefore: string
    titleStrong: string
    lead: string
  }
  faq: {
    eyebrow: string
    title: string
    lead: string
    items: { question: string; answer: string }[]
  }
  servicesPage: {
    eyebrow: string
    title: string
    lead: string
    primaryCta: string
    secondaryCta: string
    items: { icon: string; title: string; text: string }[]
    brandsEyebrow: string
    brands: string[]
    whyEyebrow: string
    whyTitle: string
    whyItems: { icon: string; title: string; text: string }[]
    ctaTitle: string
    ctaLead: string
    ctaPrimary: string
    ctaSecondary: string
  }
  contactPage: {
    eyebrow: string
    title: string
    lead: string
  }
  statusPage: {
    eyebrow: string
    title: string
    lead: string
  }
  /** Workshop contact details shown on Contact + footer */
  contactDetails: {
    phone: string
    email: string
    address: string
    hours: string
    whatsappNumber: string
    facebookUrl: string
    instagramUrl: string
    googleMapsUrl: string
  }
}

export const DEFAULT_SITE: SiteContent = {
  id: "main",
  updatedAt: new Date(0).toISOString(),
  hero: {
    eyebrow: "Colmad Auto · German Engines Specialists",
    line1: "Precision.",
    line2: "Performance.",
    line3: "Trust.",
    lead: "Specialist servicing and repairs for BMW and Mercedes-Benz. Minor and major services, diagnostics, brakes, suspension and engine overhauls.",
    primaryCta: "Our Services",
    secondaryCta: "Chat With Us",
  },
  homeServices: {
    eyebrow: "What we do",
    title: "Services Offered",
    cards: [
      {
        cat: "Servicing",
        title: "Routine Servicing",
        text: "Minor and major car services, including oil and fluid changes that keep German engines reliable.",
        img: "/gallery/gallery-09.webp",
        tags: ["Oil & Fluids", "Minor & Major"],
        accent: "mint",
      },
      {
        cat: "Specialties",
        title: "German Vehicle Specialties",
        text: "Focused work on BMW and Mercedes-Benz — diagnostics and repairs that need specialist equipment.",
        img: "/gallery/gallery-05.webp",
        tags: ["BMW", "Mercedes-Benz"],
        accent: "peach",
      },
      {
        cat: "Repairs",
        title: "Mechanical & Safety Repairs",
        text: "Brake work, suspension repairs and engine overhauls done properly the first time.",
        img: "/gallery/gallery-34.webp",
        tags: ["Brakes", "Engine"],
        accent: "sky",
      },
      {
        cat: "Diagnostics",
        title: "Computer Diagnostics",
        text: "Proper fault-finding with specialist tools — we fix the cause, not just clear the light.",
        img: "/gallery/gallery-20.webp",
        tags: ["Scan", "Fault codes"],
        accent: "mint",
      },
      {
        cat: "Cooling",
        title: "Cooling & Aircon",
        text: "Overheating, leaks and aircon that does not cool — sorted with the right parts and gas.",
        img: "/gallery/gallery-29.webp",
        tags: ["Radiator", "A/C"],
        accent: "sky",
      },
      {
        cat: "Body",
        title: "Paint & Body Work",
        text: "Panel prep, masking and respray in our booth for a clean, lasting finish.",
        img: "/gallery/gallery-13.webp",
        tags: ["Respray", "Body"],
        accent: "peach",
      },
    ],
  },
  about: {
    eyebrow: "About us",
    title: "The team behind Colmad Auto",
    p1: "We are German engines specialists for BMW, Mercedes-Benz and more, focused on honest diagnosis and repairs done properly the first time.",
    p2: "From a routine service to a full overhaul, you deal with the same people who work on your car in the bay.",
  },
  testimonials: {
    eyebrow: "Testimonials",
    title: "What customers say",
    items: [
      { name: "Thabo M.", text: "Honest diagnosis — my BMW felt new again.", stars: 5 },
      { name: "Sarah K.", text: "Clear updates and ready when they said.", stars: 5 },
      { name: "Johan P.", text: "Proper German-car specialists. Trusted.", stars: 5 },
      { name: "Lerato N.", text: "Fair price, neat work, no runaround.", stars: 5 },
      { name: "David R.", text: "Booked my Mercedes in online, dropped it off next morning, and they kept me updated the whole way.", stars: 5 },
      { name: "Amelia S.", text: "They found the real fault fast. No guessing, no upselling — just solid workshop work.", stars: 5 },
      { name: "Pieter V.", text: "My Audi was rough on cold starts. Sorted in two days and runs smooth now.", stars: 5 },
      { name: "Naledi T.", text: "Friendly team, clean workshop, and they explained every repair before doing it.", stars: 5 },
    ],
  },
  cta: {
    eyebrow: "Book a service",
    titleBefore: "Your Car Deserves the",
    titleStrong: "Best Care.",
    lead: "Expert servicing, reliable repairs, and complete peace of mind.",
  },
  faq: {
    eyebrow: "FAQ",
    title: "Common questions",
    lead: "Quick answers about booking, servicing and looking after your car.",
    items: [
      {
        question: "How do I book a service?",
        answer:
          "Use Book now on the website, send us a WhatsApp, or call the workshop. Share your car brand, model and what it needs — we will confirm a drop-off slot.",
      },
      {
        question: "Which cars do you work on?",
        answer:
          "We specialise in German engines: BMW, Mercedes-Benz, Audi, Volkswagen, Porsche and Mini. Ask us if you drive something else — we will let you know honestly.",
      },
      {
        question: "How long does a service take?",
        answer:
          "A routine service is often same-day or next-day, depending on the queue. Diagnostics and bigger repairs can take longer — we keep you updated as we go.",
      },
      {
        question: "Can I track my car while it is in the workshop?",
        answer:
          "Yes. Use Check Car Status with the phone number you booked with to see progress, notes and when it is ready for collection.",
      },
      {
        question: "Do you diagnose warning lights and strange noises?",
        answer:
          "Yes. We run proper diagnostics first so we fix the cause, not just the symptom, then explain the options before any major work.",
      },
      {
        question: "What should I bring when I drop the car off?",
        answer:
          "Your keys, a contact number we can reach you on, and a short note of the problem or service you need. Service history helps if you have it. After you book in, you can also track your car here under Check Car Status with the same phone number.",
      },
    ],
  },
  servicesPage: {
    eyebrow: "What we do",
    title: "Services we offer",
    lead: "Workshop specialists for German cars, plus mobile service with our official partner Home Drive Mechanics.",
    primaryCta: "Book a service",
    secondaryCta: "Check car status",
    items: [
      { icon: "wrench", title: "Servicing & maintenance", text: "Minor and major services, oils and filters that keep German engines reliable." },
      { icon: "scan", title: "Computer diagnostics", text: "Proper scans and fault-finding — we fix the cause, not just the warning light." },
      { icon: "cog", title: "Engine repair & rebuilds", text: "Noises, power loss, overheating, or a complete engine overhaul done properly." },
      { icon: "gearbox", title: "Gearbox & transmission", text: "Jerky shifts, slipping, or no drive — diagnostics and repair for auto and manual." },
      { icon: "brake", title: "Brakes & suspension", text: "Pads, discs, shocks and bushes for safe stopping and a smooth, confident ride." },
      { icon: "zap", title: "Electrical & starting", text: "Batteries, alternators, sensors, warning lights and charging faults." },
      { icon: "fan", title: "Cooling system", text: "Radiators, water pumps, thermostats and leaks that cause overheating." },
      { icon: "snow", title: "Air conditioning", text: "Weak cooling, strange smells or no cold air — regas, leaks and compressor work." },
      { icon: "clutch", title: "Clutch & drivetrain", text: "Clutch kits, flywheels and related drivetrain issues sorted the right way." },
      { icon: "align", title: "Wheel alignment & tyres", text: "Pulling, uneven wear and vibration — alignment and balancing for a straight drive." },
      { icon: "inspect", title: "Pre-purchase inspection", text: "Buying a used BMW or Mercedes? We check it properly before you pay." },
      { icon: "paint", title: "Paint & body work", text: "Panel prep, masking and respray in our booth for a clean, lasting finish." },
    ],
    brandsEyebrow: "Brands we look after",
    brands: [
      "BMW",
      "Mercedes-Benz",
      "Audi",
      "Volkswagen",
      "Porsche",
      "Mini",
      "Opel",
      "Smart",
      "Škoda",
      "SEAT",
    ],
    whyEyebrow: "Why Colmad Auto",
    whyTitle: "Done right, kept simple",
    whyItems: [
      {
        icon: "gauge",
        title: "German-car specialists",
        text: "BMW, Mercedes-Benz, Audi and more: German engines are what we know best.",
      },
      {
        icon: "shield",
        title: "Honest diagnosis",
        text: "Proper fault-finding first, so you only pay for what your car actually needs.",
      },
      {
        icon: "clipboard",
        title: "Track your repair",
        text: "Check your car's status online at any time and see how far along the job is.",
      },
    ],
    ctaTitle: "Not sure what your car needs?",
    ctaLead: "Tell us what you are experiencing and we will point you in the right direction.",
    ctaPrimary: "Chat With Us",
    ctaSecondary: "Contact details",
  },
  contactPage: {
    eyebrow: "Get in touch",
    title: "Contact Colmad Auto",
    lead: "WhatsApp, call, or chat — we will get back to you with clear next steps.",
  },
  statusPage: {
    eyebrow: "Track your job",
    title: "Check your car status",
    lead: "Enter the phone number you used with us to see progress, photos, and your invoice when paid.",
  },
  contactDetails: {
    phone: "084 419 5749",
    email: "",
    address: "",
    hours: "",
    whatsappNumber: "27782216944",
    facebookUrl: "https://www.facebook.com/colmadauto/",
    instagramUrl: "https://www.instagram.com/colmad_auto_/",
    googleMapsUrl: "https://share.google/ixm0k3wqa5QxnUq17",
  },
}

function mergeServicesPage(
  raw?: Partial<SiteContent["servicesPage"]> | null
): SiteContent["servicesPage"] {
  const d = DEFAULT_SITE.servicesPage
  const s = raw ?? {}
  return {
    ...d,
    ...s,
    items: Array.isArray(s.items) ? s.items : d.items,
    brands: Array.isArray(s.brands) ? s.brands : d.brands,
    whyItems: Array.isArray(s.whyItems) ? s.whyItems : d.whyItems,
  }
}

export function mergeSite(raw?: Partial<SiteContent> | null): SiteContent {
  const d = DEFAULT_SITE
  if (!raw) return { ...d, updatedAt: new Date().toISOString() }
  return {
    id: "main",
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
    hero: { ...d.hero, ...(raw.hero ?? {}) },
    homeServices: {
      ...d.homeServices,
      ...(raw.homeServices ?? {}),
      cards: Array.isArray(raw.homeServices?.cards) ? raw.homeServices.cards : d.homeServices.cards,
    },
    about: { ...d.about, ...(raw.about ?? {}) },
    testimonials: {
      ...d.testimonials,
      ...(raw.testimonials ?? {}),
      items: Array.isArray(raw.testimonials?.items) ? raw.testimonials.items : d.testimonials.items,
    },
    cta: { ...d.cta, ...(raw.cta ?? {}) },
    faq: {
      ...d.faq,
      ...(raw.faq ?? {}),
      items: Array.isArray(raw.faq?.items) ? raw.faq.items : d.faq.items,
    },
    servicesPage: mergeServicesPage(raw.servicesPage),
    contactPage: { ...d.contactPage, ...(raw.contactPage ?? {}) },
    statusPage: { ...d.statusPage, ...(raw.statusPage ?? {}) },
    contactDetails: { ...d.contactDetails, ...(raw.contactDetails ?? {}) },
  }
}
