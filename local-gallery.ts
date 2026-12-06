/**
 * Workshop photos that already live in /public/gallery.
 * Seeded into Mongo so admin + /api/gallery match the public site.
 */
export const LOCAL_GALLERY_ALTS = [
  "White BMW 3 Series in the workshop, bonnet raised",
  "White BMW 3 Series with the bonnet open",
  "White BMW 3 Series ready for service",
  "Audi A5 parked in the workshop bay",
  "Silver BMW coupe raised on a two-post lift",
  "BMW interior stripped back for repair",
  "Single-cab bakkie masked up for paint",
  "Bakkie masked and ready for respray",
  "Castrol Magnatec oil beside an open engine bay",
  "Colmad Auto workshop entrance",
  "Audi Q3 and a Colmad Auto-branded car in the workshop",
  "Polishing the bonnet of an Isuzu bakkie",
  "Spray-painting a white bakkie",
  "VW Polo sanded and masked for paint",
  "VW Polo in primer",
  "VW Polo in the spray booth",
  "Silver BMW with a red BMW on the lift behind",
  "Red BMW 3 Series raised on the lift",
  "Silver BMW 3 Series in the workshop, red BMW on the lift behind",
  "Technician at work beside a silver BMW",
  "Technicians inspecting a silver BMW engine bay",
  "Red BMW on the two-post lift",
  "White BMW 3 Series with the bonnet up",
  "White BMW 3 Series front end",
  "White VW Polo Vivo in the workshop corridor",
  "White VW Polo Vivo in the workshop corridor, rear view",
  "Silver Jaguar XF in the workshop",
  "Black BMW X5 outside the workshop",
  "VW Scirocco with the bonnet open and tool kit out",
  "VW Scirocco with headlights on, tool kit ready",
  "White Mercedes-Benz C-Class raised on axle stands",
  "Red Renault Kwid on the lift with a technician underneath",
  "Trolley jack in place and wheel off a white car",
  "New brake disc ready to fit beside the exposed brake assembly",
  "FilterPro service filters on the back seat",
  "Recovery truck outside the workshop",
  "Black BMW 3 Series with a Colmad Auto door sticker",
  "Black BMW 3 Series parked outside the workshop",
  "Engine on the hoist, white BMW waiting behind",
  "Engine on the hoist during a rebuild",
  "Engine lifted out of the bay",
  "White BMW awaiting front-end repair",
  "Black BMW 3 Series, bonnet open for diagnostics",
  "Black BMW 3 Series engine bay inspection",
  "Black BMW 3 Series outside the workshop, bonnet raised",
  "Black BMW 3 Series ready for collection",
] as const

export type LocalGallerySeed = {
  publicId: string
  url: string
  thumbUrl: string
  alt: string
  order: number
  createdAt: string
}

export function buildLocalGallerySeeds(now = new Date().toISOString()): LocalGallerySeed[] {
  return LOCAL_GALLERY_ALTS.map((alt, i) => {
    const n = String(i + 1).padStart(2, "0")
    return {
      publicId: `local/gallery-${n}`,
      url: `/gallery/gallery-${n}.webp`,
      thumbUrl: `/gallery/gallery-${n}-t.webp`,
      alt,
      order: i,
      createdAt: now,
    }
  })
}

export function isLocalGalleryId(publicId: string) {
  return publicId.startsWith("local/")
}
