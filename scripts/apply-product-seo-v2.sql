-- One-time reviewed catalogue copy update. Apply after the product_search_copy migration.
-- The transaction stops without changing products if the reviewed catalogue has changed.
begin;

do $apply$
declare
  changes jsonb := $seo_copy$[
  {
    "id": "1012411c-0ac7-434c-a020-095b79b93c11",
    "slug": "handmade-maroon-crochet-muffler",
    "old": {
      "name": "Crochet Muffler",
      "description": "Stay cozy with this handmade burgundy crochet muffler crafted from acrylic yarn. Featuring a textured open-work stitch and delicate fringed ends, this wearable accessory adds a touch of artisanal warmth to your cold-weather outfits.",
      "seo_description": "Discover this handmade burgundy crochet muffler crafted from acrylic yarn with fringed ends. Add artisanal warmth to your wardrobe.",
      "materials": "Premium Acrylic Yarn",
      "dimensions": "3 in wide · 73 in long",
      "included_items": "One Muffler",
      "care_instructions": "Handwash with delicate cloth detergent",
      "variants": [
        "Burgundy Mesh Muffler"
      ]
    },
    "new": {
      "card": "Crochet Muffler",
      "heading": "Handmade Crochet Muffler – Burgundy Winter Scarf",
      "title": "Handmade Burgundy Crochet Muffler with Fringe | Luvia",
      "meta": "Slim handmade burgundy crochet muffler with eyelet stitching and knotted fringe. Soft, warm and made to be gifted. Shipped across India.",
      "description": "Stay cozy with this handmade burgundy crochet muffler crafted from acrylic yarn. Featuring a textured open-work stitch and delicate fringed ends, this wearable accessory adds a touch of artisanal warmth to your cold-weather outfits."
    }
  },
  {
    "id": "8334ea18-9949-43b0-9995-24f2ea0539d9",
    "slug": "woollen-headband",
    "old": {
      "name": "Woollen Headband",
      "description": "Complete your everyday look with this handmade woollen headband featuring a striped pattern in shades of pink, white, and grey. Crafted for comfortable wear, this versatile piece adds a cozy touch to any outfit and keeps you warm.",
      "seo_description": "Shop the handmade woollen headband featuring a pink, white, and grey striped pattern. Crafted for comfortable wear and everyday styling.",
      "materials": "Soft Wool",
      "dimensions": null,
      "included_items": "One Headband",
      "care_instructions": "Hand Wash with delicate wash detergent",
      "variants": [
        "Black Texture",
        "Blue Texture",
        "Pink Grey Mix",
        "Pink Texture",
        "Textured in middle"
      ]
    },
    "new": {
      "card": "Crochet Woollen Headband",
      "heading": "Crochet Woollen Headband - Handmade Winter Accessory",
      "title": "Crochet Woollen Headband - Handmade | Luvia",
      "meta": "Handmade crochet woollen headband, available in a range of colours and textures. A cosy everyday winter accessory.",
      "description": "Complete your everyday look with this handmade woollen headband. Available in different colours and textures, this cosy accessory adds warmth to your outfit. Choose your preferred variant before ordering."
    }
  },
  {
    "id": "db38f74e-9b53-4757-a07f-cf6ccdfefcbd",
    "slug": "chunky-crochet-dumpling-clutch-bag",
    "old": {
      "name": "Chunky Dumpling Clutch Bag",
      "description": "Handcrafted with a textured stitch pattern, this crochet clutch bag features a soft dumpling silhouette in warm beige and muted blush tones. Its structured top edge and slouchy fold design create a relaxed yet elegant shape, making it a versatile accessory for casual gatherings, party , or a festive celebration.",
      "seo_description": "Discover this handcrafted crochet clutch bag, featuring a soft dumpling silhouette in warm beige and subtle blush tones with a textured stitch finish.",
      "materials": "Metallic yarn",
      "dimensions": "9 inches by 5.5 inches.",
      "included_items": "One clutch handbag",
      "care_instructions": "Wipe with dry cloth",
      "variants": [
        "Metallic Rose Gold"
      ]
    },
    "new": {
      "card": "Crochet Dumpling Clutch Bag",
      "heading": "Chunky Crochet Dumpling Clutch Bag - Handmade Accessory",
      "title": "Crochet Dumpling Clutch Bag – Handmade | Luvia",
      "meta": "Handmade chunky crochet clutch with a soft dumpling shape. A statement accessory or gift from Luvia.",
      "description": "Handcrafted with a textured stitch pattern, this crochet clutch bag features a soft dumpling silhouette. Its structured top edge and slouchy fold design create a relaxed yet elegant shape for casual gatherings, parties or festive celebrations. Choose from the available colours."
    }
  },
  {
    "id": "d8744949-c3df-43aa-83b0-31abc2a22d86",
    "slug": "lotus-flower-decor",
    "old": {
      "name": "Lotus Flower Decor",
      "description": "Add a touch of handmade warmth to your home with this lovely crochet lotus flower decor. Featuring vibrant pink petals and green leaves, it brings a charming, artisanal touch to your living space or prayer altar.",
      "seo_description": "Discover the handmade crochet lotus flower decor featuring vibrant pink petals and green leaves, bringing an artisanal touch to your living space.",
      "materials": "Premium acrylic yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": null,
      "variants": [
        "Handmade Crochet Lotus Flower Decor"
      ]
    },
    "new": {
      "card": "Crochet Lotus Flower Decor",
      "heading": "Handmade Crochet Lotus Flower Home Decor",
      "title": "Crochet Lotus Flower Decor – Handmade Home Accent | Luvia",
      "meta": "Handmade crochet lotus flower with vibrant pink petals and green leaves. A warm decor accent or gift for your home, desk or festive table.",
      "description": "Add a touch of handmade warmth to your home with this lovely crochet lotus flower decor. Featuring vibrant pink petals and green leaves, it brings a charming, artisanal touch to your living space or prayer altar."
    }
  },
  {
    "id": "0a8311d3-fb1d-4d87-b381-022e26c46e7c",
    "slug": "red-rose-curtain-tieback",
    "old": {
      "name": "Red Rose Curtain Tieback",
      "description": "Add a touch of handcrafted charm to your home with this crochet red rose curtain tieback, featuring green leaves. Made from acrylic yarn, this decorative piece brings artisan texture to your living space while neatly holding back your curtains.",
      "seo_description": "Discover our handmade crochet red rose curtain tieback crafted from acrylic yarn with green leaves, complete with a 2 inch flower and 4 inch tie.",
      "materials": "Acrylic yarn",
      "dimensions": "Flower size 2 inch, tieback size 4 inch open",
      "included_items": "one product unit/set",
      "care_instructions": "Hand wash with shampoo",
      "variants": [
        "Crimson Rose"
      ]
    },
    "new": {
      "card": "Crochet Rose Curtain Tieback",
      "heading": "Crochet Red Rose Curtain Tieback – Handmade Home Decor",
      "title": "Crochet Red Rose Curtain Tieback – Handmade | Luvia",
      "meta": "Handmade crochet red rose curtain tieback with green leaves, made from acrylic yarn. A charming handcrafted touch for your home.",
      "description": "Add a touch of handcrafted charm to your home with this crochet red rose curtain tieback, featuring green leaves. Made from acrylic yarn, this decorative piece brings artisan texture to your living space while neatly holding back your curtains."
    }
  },
  {
    "id": "7e3fcdd7-997d-4db4-afe0-05ed3c3ac40e",
    "slug": "rose-mat-coaster",
    "old": {
      "name": "Rose Mat/Coaster",
      "description": "This round crochet mat features a white center, bordered with vibrant red rose blooms and a leafy green trim. It serves as a reusable, handmade alternative to traditional flower rangolis for your pooja space or festive table, or simply functions as a decorative coaster.",
      "seo_description": "Discover the Rose Mat/Coaster, a round handmade crochet mat featuring a white center bordered with red rose blooms and a leafy trim for festive decor.",
      "materials": "Handmade with acrylic yarn.",
      "dimensions": "7 inches in diameter.",
      "included_items": null,
      "care_instructions": "Hand wash with mild shampoo.",
      "variants": [
        "Red"
      ]
    },
    "new": {
      "card": "Crochet Rose Coaster",
      "heading": "Crochet Rose Mat & Coaster – Handmade Table Decor",
      "title": "Crochet Rose Coaster – Handmade Table Mat | Luvia",
      "meta": "Round crochet mat with a white centre and a border of red roses and green leaves. A reusable handmade coaster for your table or desk.",
      "description": "This round crochet mat features a white center, bordered with vibrant red rose blooms and a leafy green trim. It serves as a reusable, handmade alternative to traditional flower rangolis for your pooja space or festive table, or simply functions as a decorative coaster."
    }
  },
  {
    "id": "ce7ee6a2-112b-4252-8f0e-9b6709e61d8e",
    "slug": "tulip-mat-coaster",
    "old": {
      "name": "Tulip Mat/Coaster",
      "description": "A 6-inch round crochet coaster with a tulip design for your table or desk. Made with acrylic yarn and available in blue or red. Includes one coaster; handwash with mild shampoo.",
      "seo_description": "Discover the Tulip Mat/Coaster, a sweet handmade crochet accent for shelves, gifting, and festive decor corners.",
      "materials": "Acrylic Yarn",
      "dimensions": "6 inches in diameter",
      "included_items": "1 Coaster",
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Blue",
        "Red"
      ]
    },
    "new": {
      "card": "Crochet Tulip Coaster",
      "heading": "Crochet Tulip Coaster – 6-Inch Handmade Mat",
      "title": "Crochet Tulip Coaster – 6 Inch Handmade Mat | Luvia",
      "meta": "6-inch round crochet coaster with a tulip design, made with acrylic yarn and available in blue or red. A handmade accent for your table or desk.",
      "description": "A 6-inch round crochet coaster with a tulip design for your table or desk. Made with acrylic yarn and available in blue or red. Includes one coaster; handwash with mild shampoo."
    }
  },
  {
    "id": "7e33cb1f-d4d0-439f-b113-26748f30bb78",
    "slug": "crochet-flower-decor",
    "old": {
      "name": "Crochet Flower Decor",
      "description": "Discover this handmade green crochet tray crafted in a charming flower shape. It features a textured stitch pattern with a white and black center, ideal for holding small trinkets and accessories on your bedside table.",
      "seo_description": "Discover the handmade green crochet tray crafted in a flower shape with a textured stitch pattern and a white and black center.",
      "materials": "Acrylic Yarn",
      "dimensions": null,
      "included_items": "1 Unit",
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Handmade Green Crochet Flower Decor"
      ]
    },
    "new": {
      "card": "Crochet Flower Decor",
      "heading": "Handmade Crochet Flower Decor",
      "title": "Crochet Flower Decor - Handmade | Luvia",
      "meta": "Handmade green crochet flower decor with a textured stitch and a white and black centre. A handmade accent for your home.",
      "description": "Discover this handmade green crochet flower decor, featuring a textured stitch pattern with a white and black centre. A handmade accent for your home."
    }
  },
  {
    "id": "5e32e405-9b7c-4922-b98f-7936858d6740",
    "slug": "heart-trinket-dish",
    "old": {
      "name": "Heart Trinket Dish",
      "description": "Lovingly handcrafted in a charming heart silhouette, this crochet dish makes a sweet accent for your bedside or vanity table, perfectly sized for holding everyday earrings and small trinkets.",
      "seo_description": "Discover the handmade crochet Heart Trinket Dish, a sweet heart-shaped accent ideal for holding your everyday earrings and small bedside trinkets.",
      "materials": "Acrylic Yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Handmade Pink Crochet Heart Trinket Dish"
      ]
    },
    "new": {
      "card": "Crochet Heart Trinket Dish",
      "heading": "Crochet Heart Trinket Dish – Handmade Vanity Decor",
      "title": "Crochet Heart Trinket Dish – Handmade | Luvia",
      "meta": "Handmade crochet dish in a heart shape, a sweet accent for your bedside or vanity table. A small, easy gift from Luvia.",
      "description": "Lovingly handcrafted in a charming heart silhouette, this crochet dish makes a sweet accent for your bedside or vanity table, perfectly sized for holding everyday earrings and small trinkets."
    }
  },
  {
    "id": "8ce989f9-95a8-4d23-945d-a49bed84c0b2",
    "slug": "bunny-toy",
    "old": {
      "name": "Bella the Bunny",
      "description": "Meet **Bella the Bunny**, a handmade crochet bunny in soft cream yarn, dressed in cheerful overalls. Every stitch is made by hand by a Luvia artisan.",
      "seo_description": "Bella the Bunny is a handmade 14-inch crochet bunny toy in multiple  colour options. A soft, artisan-made gift for kids. Ships across India.",
      "materials": "Premium Velvet yarn, filled with fiber fill",
      "dimensions": "14 inches tall × 6 inches wide",
      "included_items": "1 handmade crochet bunny in your chosen colour",
      "care_instructions": "hand wash with mild shampoo",
      "variants": [
        "Blue Stripes",
        "Pink Stripes",
        "Red Overall"
      ]
    },
    "new": {
      "card": "Bella the Bunny",
      "heading": "Bella the Bunny – Handmade Crochet Bunny Toy",
      "title": "Bella the Bunny – Handmade Crochet Bunny Toy | Luvia",
      "meta": "Meet Bella, a handmade 14-inch crochet bunny toy in soft cream velvet yarn with cheerful overalls. Choose Blue Stripes, Pink Stripes or Red Overall.",
      "description": "Meet **Bella the Bunny**, a handmade crochet bunny in soft cream yarn, dressed in cheerful overalls. Every stitch is made by hand by a Luvia artisan."
    }
  },
  {
    "id": "88d58adb-3573-4c6c-ba3c-791a151c0726",
    "slug": "cute-bunny",
    "old": {
      "name": "Bo the Bunny",
      "description": "Meet **Bo the Bunny**, a mini handmade crochet bunny in soft beige yarn with dark bead eyes and sweet pink overalls. Every stitch is made by hand by a Luvia artisan.",
      "seo_description": "Bo the Bunny is a handmade mini crochet bunny in beige yarn with pink overalls. A cute artisan-made gift for kids and collectors. Ships across India.",
      "materials": "Made with acrylic yarn and fibre filling.",
      "dimensions": "4 inches tall × 3 inches wide",
      "included_items": null,
      "care_instructions": "Hand wash with mild shampoo.",
      "variants": [
        "Handmade Crochet Bunny Toy"
      ]
    },
    "new": {
      "card": "Bo the Bunny",
      "heading": "Bo the Bunny - 4-Inch Handmade Crochet Bunny",
      "title": "Bo the Bunny - 4-Inch Handmade Crochet Bunny | Luvia",
      "meta": "Meet Bo, a handmade 4-inch crochet bunny in soft beige yarn with dark bead eyes and pink overalls. Confirm age suitability before gifting to children.",
      "description": "Meet **Bo the Bunny**, a mini handmade crochet bunny in soft beige yarn with dark bead eyes and sweet pink overalls. Every stitch is made by hand by a Luvia artisan."
    }
  },
  {
    "id": "a05618a5-02de-4092-99dd-58b8e54047ee",
    "slug": "red-rose-bun-pin",
    "old": {
      "name": "Red Rose Bun pin",
      "description": "Adorn your hair with this bold red crochet rose featuring layered petals, designed to sit beautifully in a bun or updo. It makes an easy and charming addition to dress up festive and traditional looks, with customisable rose color options available.",
      "seo_description": "Discover the Red Rose Bun Pin featuring a bold red crochet rose with layered petals, designed for festive and traditional updos.",
      "materials": "Made with acrylic yarn.",
      "dimensions": null,
      "included_items": "1 Unit",
      "care_instructions": "Hand wash with mild shampoo.",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Red Rose Bun Pin",
      "heading": "Crochet Red Rose Bun Pin – Handmade Hair Accessory",
      "title": "Crochet Red Rose Bun Pin – Handmade Hair Pin | Luvia",
      "meta": "Bold handmade red crochet rose with layered petals, made to sit in a bun or updo. An easy, charming hair accessory from Luvia.",
      "description": "Adorn your hair with this bold red crochet rose featuring layered petals, designed to sit beautifully in a bun or updo. It makes an easy and charming addition to dress up festive and traditional looks, with customisable rose color options available."
    }
  },
  {
    "id": "dbb89dfa-7695-43c6-8b85-12b3ab9c75d8",
    "slug": "ivory-rose-gajra",
    "old": {
      "name": "Rose Gajra",
      "description": "Featuring a curved row of delicately textured handmade crochet roses, this Rose Gajra brings traditional charm to hairstyles. Designed to frame a hair bun gracefully, the ivory floral arrangement creates an elegant, festive, or bridal-ready accent for special celebrations and traditional occasions.",
      "seo_description": "Add timeless elegance to traditional updos with this hand-crocheted Ivory Rose Gajra, designed to curve neatly around a hair bun for special occasions.",
      "materials": "Acrylic Yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Crimson",
        "Ivory/Crimson",
        "Ivory/White"
      ]
    },
    "new": {
      "card": "Crochet Rose Gajra",
      "heading": "Crochet Rose Gajra for Bun – Festive & Bridal Hair Accessory",
      "title": "Crochet Rose Gajra for Bun – Handmade | Luvia",
      "meta": "Handmade crochet rose gajra that curves around a hair bun. Available in ivory, crimson or ivory/crimson for festive and bridal looks.",
      "description": "Featuring a curved row of delicately textured handmade crochet roses, this Rose Gajra brings traditional charm to hairstyles. Designed to frame a hair bun gracefully, the ivory floral arrangement creates an elegant, festive, or bridal-ready accent for special celebrations and traditional occasions."
    }
  },
  {
    "id": "a8e5c791-f25f-4afc-96bd-d3462a837d09",
    "slug": "boho-braids",
    "old": {
      "name": "Boho braids",
      "description": "Add an instant pop of colour to your look with these handmade crochet Boho braids. Wear them versatilely with a ponytail, bun, half-tie, or braid. Customisable colours are available upon request.",
      "seo_description": "Discover handmade crochet Boho braids by Luvia for an instant pop of colour. Style with a ponytail, bun, half-tie, or braid. Customisable colours.",
      "materials": "Acrylic yarn",
      "dimensions": "10 inches in length",
      "included_items": "1 Unit of Braids",
      "care_instructions": "Hand wash with mild shampoo and dry in shade.",
      "variants": [
        "Rainbow Stripes"
      ]
    },
    "new": {
      "card": "Crochet Boho Braids",
      "heading": "Crochet Boho Braids – Handmade Hair Accessory for Ponytail & Bun",
      "title": "Crochet Boho Braids – Handmade Hair Accessory | Luvia",
      "meta": "Handmade crochet boho braids that add a pop of colour to a ponytail, bun, half-tie or braid. A playful hair accessory shipped across India.",
      "description": "Add an instant pop of colour to your look with these handmade crochet Boho braids. Wear them versatilely with a ponytail, bun, half-tie, or braid. Customisable colours are available upon request."
    }
  },
  {
    "id": "c68079a1-3f33-4024-84be-0cecdd116dc5",
    "slug": "mini-bow-hair-clips",
    "old": {
      "name": "Mini Bow Hair Clips",
      "description": "Dainty crochet bow clips in lavender, sky blue, lilac, and ivory — a sweet everyday set for little ones, gentle on fine hair and easy to clip in and out.\n\nMore colors can be added ",
      "seo_description": "Discover dainty crochet mini bow hair clips in lavender, sky blue, lilac, and ivory. A sweet everyday set that is gentle on fine hair.",
      "materials": "Made with acrylic yarn.",
      "dimensions": "1.5 inches.",
      "included_items": "1 Pin.",
      "care_instructions": "Hand wash with mild shampoo.",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Mini Bow Hair Clips",
      "heading": "Crochet Mini Bow Hair Clips – Pastel Set",
      "title": "Crochet Mini Bow Hair Clips – Pastel Set | Luvia",
      "meta": "Dainty handmade crochet bow clips in lavender, sky blue, lilac and ivory. A sweet everyday set that is gentle on fine hair.",
      "description": "Dainty crochet bow clips in lavender, sky blue, lilac, and ivory — a sweet everyday set for little ones, gentle on fine hair and easy to clip in and out.\n\nMore colors can be added "
    }
  },
  {
    "id": "3ba9152b-af2b-476b-ab4b-19ded7c9f772",
    "slug": "scalloped-headband",
    "old": {
      "name": "Scalloped Headband",
      "description": "A soft scalloped crochet headband finished with delicate bow-tie ends, perfect for everyday wear or a warm pop of colour on special days.",
      "seo_description": "Discover the Scalloped Headband, a soft scalloped crochet headband finished with delicate bow-tie ends for everyday wear or a special day.",
      "materials": "100% cotton yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Hand wash with mild shampoo.",
      "variants": [
        "Hot Pink",
        "Hot Pink Floral",
        "Lime Green",
        "Mustard Yellow"
      ]
    },
    "new": {
      "card": "Crochet Scalloped Headband",
      "heading": "Crochet Scalloped Headband with Bow-Tie Ends",
      "title": "Crochet Scalloped Headband – Handmade | Luvia",
      "meta": "Soft handmade crochet headband with a scalloped edge and delicate bow-tie ends. A pretty everyday accessory or small gift.",
      "description": "A soft scalloped crochet headband finished with delicate bow-tie ends, perfect for everyday wear or a warm pop of colour on special days."
    }
  },
  {
    "id": "459d8f69-2399-4b21-896e-2b2c0ec5deb6",
    "slug": "rose-tassel-hair-clip",
    "old": {
      "name": "Rose Tassel Hair Clip",
      "description": "Adorn your hair with this rich maroon crochet rose paired with soft ivory tassels. Designed to trail elegantly from a half-tie, open hair, or bun, it makes a delightful addition to weddings and festive occasions.",
      "seo_description": "Discover the Rose Tassel Hair Clip featuring a rich maroon crochet rose and soft ivory tassels, ideal for weddings and festive occasions.",
      "materials": "Acrylic Yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Rose Tassel Hair Clip",
      "heading": "Crochet Rose Tassel Hair Clip – Maroon Rose with Ivory Tassels",
      "title": "Crochet Rose Tassel Hair Clip – Maroon & Ivory | Luvia",
      "meta": "Rich maroon crochet rose with soft ivory tassels that trail from a half-tie, open hair or bun. A handmade statement hair clip.",
      "description": "Adorn your hair with this rich maroon crochet rose paired with soft ivory tassels. Designed to trail elegantly from a half-tie, open hair, or bun, it makes a delightful addition to weddings and festive occasions."
    }
  },
  {
    "id": "a6b0da7c-61c9-49ee-9408-86d6b65e0f0c",
    "slug": "og-mogra-gajra",
    "old": {
      "name": "OG Mogra Gajra",
      "description": "Discover this crochet take on the classic jasmine gajra, featuring a lush trail of white/crimson blooms on a green vine. It is designed to wrap gracefully around a bun for weddings and traditional occasions, with a customizable color option available.",
      "seo_description": "Shop the OG Mogra Gajra by Luvia, a handmade crochet hair accessory featuring a lush trail of white blooms on a green vine for traditional occasions.",
      "materials": "Premium Acrylic Yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Crimson Stripe",
        "OG"
      ]
    },
    "new": {
      "card": "Crochet Mogra Gajra",
      "heading": "Crochet Mogra Gajra – Handmade Jasmine-Style Hair Accessory",
      "title": "Crochet Mogra Gajra – Handmade Hair Accessory | Luvia",
      "meta": "A crochet take on the classic jasmine gajra, with white or crimson blooms on a green vine. Handmade for festive and traditional looks.",
      "description": "Discover this crochet take on the classic jasmine gajra, featuring a lush trail of white/crimson blooms on a green vine. It is designed to wrap gracefully around a bun for weddings and traditional occasions, with a customizable color option available."
    }
  },
  {
    "id": "785f2e99-7253-41e7-ba71-fff42d624166",
    "slug": "mustard-pink-ruffle-scrunchie",
    "old": {
      "name": "Mustard & Pink Ruffle Scrunchie",
      "description": "A warm mustard-yellow crochet scrunchie edged in soft pink ruffles — a cheerful two-tone accessory that pairs well with both ethnic and casual outfits.",
      "seo_description": "Discover the mustard and pink ruffle crochet scrunchie, a two-tone handmade hair accessory designed to pair with ethnic and casual outfits.",
      "materials": "Premium Cotton Yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Ruffle Scrunchie – Mustard & Pink",
      "heading": "Crochet Ruffle Scrunchie – Mustard Yellow with Pink Frills",
      "title": "Crochet Ruffle Scrunchie – Mustard & Pink | Luvia",
      "meta": "Handmade mustard-yellow crochet scrunchie edged in soft pink ruffles. A cheerful two-tone hair tie for ethnic or casual outfits.",
      "description": "A warm mustard-yellow crochet scrunchie edged in soft pink ruffles — a cheerful two-tone accessory that pairs well with both ethnic and casual outfits."
    }
  },
  {
    "id": "dbb0fa72-eb23-4a03-94eb-22fcc4f46e39",
    "slug": "boho-braids-with-kawri-and-ghunghroo",
    "old": {
      "name": "Boho braids with Kawri and Ghunghroo",
      "description": "Enhance your hairstyle with this playful multi-strand braided ponytail wrap woven with colourful beads and bells. It is equally lovely on a high ponytail, half-ponytail, or bun to add a vibrant touch to your look. Please note that colours can be customised.",
      "seo_description": "Discover the Boho braids with Kawri and Ghunghroo, a playful multi-strand braided ponytail wrap woven with colourful beads and bells.",
      "materials": "Acrylic Yarn, Kawri and Ghunghroo",
      "dimensions": "10 inches",
      "included_items": null,
      "care_instructions": "handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Boho Braids with Kawri & Ghunghroo",
      "heading": "Crochet Boho Braids with Kawri & Ghunghroo – Handmade",
      "title": "Boho Braids with Kawri & Ghunghroo – Handmade | Luvia",
      "meta": "Playful multi-strand crochet braided wrap woven with colourful beads and bells. A handmade hair accessory for festive and everyday looks.",
      "description": "Enhance your hairstyle with this playful multi-strand braided ponytail wrap woven with colourful beads and bells. It is equally lovely on a high ponytail, half-ponytail, or bun to add a vibrant touch to your look. Please note that colours can be customised."
    }
  },
  {
    "id": "7d640c96-43eb-45fb-b2f9-f0e5123adabb",
    "slug": "lilac-ruffle-scrunchie",
    "old": {
      "name": "Lilac Ruffle Scrunchie",
      "description": "Add a pretty pop of pastel colour to everyday wear with this soft lilac crochet scrunchie featuring a frilly ruffled edge. It is crafted to be gentle on hair while styling your look.",
      "seo_description": "Shop the lilac ruffle scrunchie from Luvia. A soft lilac crochet hair accessory with a frilly ruffled edge, designed for everyday wear.",
      "materials": "Acrylic Yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Ruffle Scrunchie – Lilac",
      "heading": "Crochet Lilac Ruffle Scrunchie – Handmade Hair Tie",
      "title": "Crochet Lilac Ruffle Scrunchie – Handmade | Luvia",
      "meta": "Soft lilac handmade crochet scrunchie with a frilly ruffled edge, made to be gentle on hair. A pastel everyday hair tie from Luvia.",
      "description": "Add a pretty pop of pastel colour to everyday wear with this soft lilac crochet scrunchie featuring a frilly ruffled edge. It is crafted to be gentle on hair while styling your look."
    }
  },
  {
    "id": "6144ae17-c34c-47ae-a213-b4d3284877c8",
    "slug": "tricolour-ruffle-scrunchie",
    "old": {
      "name": "Tricolour Ruffle Scrunchie",
      "description": "Celebrate patriotic occasions with this handmade tricolour crochet scrunchie. Featuring a green inner band, textured white middle frills, and a scalloped saffron border, this ruffled hair accessory adds a festive touch to hairstyles for Independence Day, Republic Day, and national celebrations.",
      "seo_description": "Handmade crochet tricolour ruffle scrunchie in saffron, white, and green. A festive hair accessory designed for Independence Day and patriotic celebrations.",
      "materials": "Acrylic Yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Tricolour Scrunchie",
      "heading": "Crochet Tricolour Ruffle Scrunchie – Handmade Hair Tie",
      "title": "Crochet Tricolour Scrunchie – Handmade Hair Tie | Luvia",
      "meta": "Handmade tricolour crochet scrunchie with a green inner band and textured white frills. A festive hair tie for patriotic occasions.",
      "description": "Celebrate patriotic occasions with this handmade tricolour crochet scrunchie. Featuring a green inner band, textured white middle frills, and a scalloped saffron border, this ruffled hair accessory adds a festive touch to hairstyles for Independence Day, Republic Day, and national celebrations."
    }
  },
  {
    "id": "a0d2cdb7-692d-4666-8d97-aa2dfebf94e8",
    "slug": "watermelon-slice-keychain",
    "old": {
      "name": "Watermelon Slice Keychain",
      "description": "This handcrafted keychain features a vibrant watermelon slice motif worked in bold red, crisp white, and bright green crochet. Detailed with stitched black seeds, it is attached to a polished gold-tone keyring with a lobster clasp, adding a playful fruit accent to keys, totes, or backpacks.\n\nSize, keychain clasp color can be customised ",
      "seo_description": "This crochet watermelon slice keychain features stitched seed details and a gold-tone clasp. Brighten your keys and bags with handmade charm.",
      "materials": "Acrylic yarn",
      "dimensions": null,
      "included_items": "One watermelon slice keychain",
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Watermelon Keychain",
      "heading": "Crochet Watermelon Slice Keychain – Handmade",
      "title": "Crochet Watermelon Slice Keychain – Handmade | Luvia",
      "meta": "Handmade crochet keychain with a watermelon slice motif in bold red, white and green, finished with stitched details. A fun, affordable gift.",
      "description": "This handcrafted keychain features a vibrant watermelon slice motif worked in bold red, crisp white, and bright green crochet. Detailed with stitched black seeds, it is attached to a polished gold-tone keyring with a lobster clasp, adding a playful fruit accent to keys, totes, or backpacks.\n\nSize, keychain clasp color can be customised "
    }
  },
  {
    "id": "72748f0b-c6ca-48e4-ba24-5b9a33181849",
    "slug": "hanging-spider-man",
    "old": {
      "name": " Hanging Spider-Man",
      "description": "Discover this charming handmade crochet hanging Spider-Man, suspended from a web. Crafted with care, this playful piece adds a fun touch to your car or study table.",
      "seo_description": "Handmade crochet hanging Spider-Man charm with a web, crafted from acrylic yarn and fiber fill.",
      "materials": "Acrylic Yarn and Fiber Fill",
      "dimensions": "2.5-3 Inches spiderman hanging with 7-8 inches web",
      "included_items": "One Hanging Spiderman",
      "care_instructions": "Handwash with Mild Shampoo",
      "variants": [
        "Hanging Spiderman"
      ]
    },
    "new": {
      "card": "Crochet Hanging Web Charm",
      "heading": "Crochet Hanging Charm for Car Mirror – Handmade",
      "title": "Crochet Hanging Charm for Car – Handmade | Luvia",
      "meta": "Playful handmade crochet character hanging from a web, made to add a fun touch to your car. Check the product page for size and attachment.",
      "description": "Discover this charming handmade crochet hanging Spider-Man, suspended from a web. Crafted with care, this playful piece adds a fun touch to your car or study table."
    }
  },
  {
    "id": "31056c58-e305-4445-80dc-22e05800a708",
    "slug": "panda-charm",
    "old": {
      "name": "Panda Charm",
      "description": "Handcrafted with acrylic wool and fiber fill, this sweet crochet panda charm features neat stitches, an embroidered sleeping face, and a green base. Suspended from a vibrant red hanging cord, this 2 to 2.5-inch accessory brings a playful handmade touch to bags, keyrings, or car mirrors.",
      "seo_description": "This handmade crochet Panda Charm features an embroidered face, neat stitches, a green base, and a red hanging cord. Sized 2 to 2.5 inches in height.",
      "materials": "Made with acrylic wool and fiber fill.",
      "dimensions": "Height: 2 - 2.5 inches.",
      "included_items": null,
      "care_instructions": "Hand wash with mild shampoo. Do not use bleach. Do not machine wash.",
      "variants": [
        "Panda"
      ]
    },
    "new": {
      "card": "Crochet Panda Charm",
      "heading": "Crochet Panda Charm – Handmade Sleeping Panda",
      "title": "Crochet Panda Charm – Handmade Sleeping Panda | Luvia",
      "meta": "Handmade crochet panda charm with neat stitches, an embroidered sleeping face and a green base. A cute handmade gift or keepsake.",
      "description": "Handcrafted with acrylic wool and fiber fill, this sweet crochet panda charm features neat stitches, an embroidered sleeping face, and a green base. Suspended from a vibrant red hanging cord, this 2 to 2.5-inch accessory brings a playful handmade touch to bags, keyrings, or car mirrors."
    }
  },
  {
    "id": "21b3aaa2-be8b-462f-ae94-bdcf27afc793",
    "slug": "rainbow-charm-bag-car-keychain",
    "old": {
      "name": "Rainbow Charm — Bag, Car & Keychain",
      "description": "Add a cheerful touch to your everyday accessories with this colourful crochet rainbow charm. Designed with a soft tassel or cloud finish, it easily clips onto your bags, keys, or car mirror and is fully customisable in colour and size.",
      "seo_description": "Discover the colourful crochet rainbow charm designed to clip onto bags, keys, or car mirrors, featuring a soft tassel or cloud finish.",
      "materials": "Acrylic Yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Rainbow Charm",
      "heading": "Crochet Rainbow Charm – Bag, Car & Keychain",
      "title": "Crochet Rainbow Charm for Bag, Car & Keys | Luvia",
      "meta": "Colourful handmade crochet rainbow charm with a soft tassel or cloud finish. Clip it on a bag, car mirror or keys for a cheerful touch.",
      "description": "Add a cheerful touch to your everyday accessories with this colourful crochet rainbow charm. Designed with a soft tassel or cloud finish, it easily clips onto your bags, keys, or car mirror and is fully customisable in colour and size."
    }
  },
  {
    "id": "63448c7a-00cc-4b13-9f81-29d04190d028",
    "slug": "evil-eye-charm-bag-key-car",
    "old": {
      "name": "Evil Eye Charm (Bag / Key / Car)",
      "description": "Add a touch of protection and style to your daily accessories with this royal-blue crochet evil-eye charm. Featuring a distinctive scalloped edge, this versatile piece can be used as a bag charm, a keychain, or a car mirror hanging. Customisable colours are available.",
      "seo_description": "Discover the royal-blue crochet evil-eye charm with a scalloped edge. Versatile handmade accessory for bags, keys, or car mirrors.",
      "materials": "Acrylic Yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Evil Eye Charm",
      "heading": "Crochet Evil Eye Charm – Handmade Bag, Key & Car Charm",
      "title": "Crochet Evil Eye Charm – Bag, Key & Car | Luvia",
      "meta": "Royal-blue handmade crochet evil eye charm with a distinctive scalloped edge. A stylish accessory for your bag, keys or car.",
      "description": "Add a touch of protection and style to your daily accessories with this royal-blue crochet evil-eye charm. Featuring a distinctive scalloped edge, this versatile piece can be used as a bag charm, a keychain, or a car mirror hanging. Customisable colours are available."
    }
  },
  {
    "id": "50b7376b-55c4-4bc6-8582-65d6ea2cf23e",
    "slug": "paw-print-charm-collection",
    "old": {
      "name": "Paw Print Charm Collection",
      "description": "Celebrate your pet with this rust-and-black crochet paw print charm. Designed for versatility, it can be styled as a bag charm, car mirror charm, keychain, or fridge magnet, making it a sweet gift for pet lovers. The colours are fully customisable.",
      "seo_description": "Discover the rust-and-black crochet paw print charm, styled for bags, car mirrors, keys, or fridges. A sweet and customisable gift for pet lovers.",
      "materials": "Acrylic wool",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Paw Print Charm",
      "heading": "Crochet Paw Print Charm – Gift for Pet Parents",
      "title": "Crochet Paw Print Charm – Gift for Pet Lovers | Luvia",
      "meta": "Rust-and-black handmade crochet paw print charm, styled as a bag charm, car mirror charm or more. A thoughtful gift for pet parents.",
      "description": "Celebrate your pet with this rust-and-black crochet paw print charm. Designed for versatility, it can be styled as a bag charm, car mirror charm, keychain, or fridge magnet, making it a sweet gift for pet lovers. The colours are fully customisable."
    }
  },
  {
    "id": "c2de8cd3-4fc8-4e5b-9a18-f7e8938309c6",
    "slug": "headphone-keychain",
    "old": {
      "name": "Headphone Keychain",
      "description": "Add a playful handmade touch to your everyday essentials with this charming crochet headphone keychain. Featuring bright yellow, blue, white, and black yarn details attached to a gold-toned clasp, it brings a cheerful style to bags and keys.",
      "seo_description": "Discover the handmade crochet headphone keychain featuring bright yellow, blue, white, and black yarn details attached to a gold-toned clasp.",
      "materials": null,
      "dimensions": null,
      "included_items": null,
      "care_instructions": null,
      "variants": [
        "Handmade Crochet Headphone Keychain"
      ]
    },
    "new": {
      "card": "Crochet Headphone Keychain",
      "heading": "Crochet Headphone Keychain – Handmade Colourful Charm",
      "title": "Crochet Headphone Keychain – Handmade | Luvia",
      "meta": "Playful handmade crochet headphone keychain in bright yellow, blue and white. A fun everyday keychain or small gift from Luvia.",
      "description": "Add a playful handmade touch to your everyday essentials with this charming crochet headphone keychain. Featuring bright yellow, blue, white, and black yarn details attached to a gold-toned clasp, it brings a cheerful style to bags and keys."
    }
  },
  {
    "id": "68154695-8beb-41bf-b03c-de9d5a35e812",
    "slug": "angel-wings",
    "old": {
      "name": "Angel Wings",
      "description": "Add a gentle touch of charm to your daily accessories with this handcrafted crochet angel wing design, featuring a neat stitch texture attached securely to a metallic hanging chain.",
      "seo_description": "Discover the handcrafted crochet angel wing charm featuring a neat stitch texture attached securely to a metallic hanging chain for your daily accessories.",
      "materials": null,
      "dimensions": null,
      "included_items": null,
      "care_instructions": null,
      "variants": [
        "Handmade Crochet Angel Wings Charm"
      ]
    },
    "new": {
      "card": "Crochet Angel Wings Keychain & Bag Charm",
      "heading": "Crochet Angel Wings Keychain & Bag Charm - Handmade",
      "title": "Crochet Angel Wings Keychain & Bag Charm | Luvia",
      "meta": "Handcrafted crochet angel wings with a neat stitch texture, a handmade keychain and bag charm for your accessories.",
      "description": "Add a gentle touch of charm to your daily accessories with this handcrafted crochet angel wing design, featuring a neat stitch texture attached securely to a metallic hanging chain."
    }
  },
  {
    "id": "4d96c159-5ae2-4e08-9462-6da6ecd09d7e",
    "slug": "crescent-moon-keychain",
    "old": {
      "name": "Crescent Moon Keychain",
      "description": "This handmade crochet crescent moon keychain features a light base accented with multicolored speckles. It is attached to a polished gold-tone keyring, offering a simple way to accessorize your bags or keys with a handcrafted touch.",
      "seo_description": "This handmade crochet crescent moon keychain features a light base with multicolored speckles and a polished gold-tone keyring for your accessories.",
      "materials": "Ctton and Acrylic Yarn blend",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with shampoo",
      "variants": [
        "Handmade Crochet Crescent Moon Keychain"
      ]
    },
    "new": {
      "card": "Crochet Crescent Moon Keychain",
      "heading": "Crochet Crescent Moon Keychain with Gold-Tone Ring",
      "title": "Crochet Crescent Moon Keychain – Handmade | Luvia",
      "meta": "Handmade crochet crescent moon keychain with a light base, multicoloured speckles and a polished gold-tone attachment.",
      "description": "This handmade crochet crescent moon keychain features a light base accented with multicolored speckles. It is attached to a polished gold-tone keyring, offering a simple way to accessorize your bags or keys with a handcrafted touch."
    }
  },
  {
    "id": "3cca308a-4ee0-4896-b7ac-58ce819cbc68",
    "slug": "star-keychain",
    "old": {
      "name": "Star Keychain",
      "description": "Add a handmade touch to your everyday keys with this lovely multicolored crochet star keychain. It is carefully crafted with intricate stitching and attached to a sturdy silver-toned metal ring.",
      "seo_description": "Discover the handmade multicolored crochet star keychain featuring intricate stitching and a sturdy silver-toned metal ring for your everyday keys.",
      "materials": "Cotton and Acrylic Yarn blend",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Multicolor Crochet Star Keychain"
      ]
    },
    "new": {
      "card": "Crochet Star Keychain",
      "heading": "Crochet Star Keychain – Handmade Multicolour Charm",
      "title": "Crochet Star Keychain – Handmade Multicolour | Luvia",
      "meta": "Lovely handmade multicoloured crochet star keychain with intricate stitching. A cute handmade gift for your keys.",
      "description": "Add a handmade touch to your everyday keys with this lovely multicolored crochet star keychain. It is carefully crafted with intricate stitching and attached to a sturdy silver-toned metal ring."
    }
  },
  {
    "id": "698e10c5-f816-4025-a60c-127c7d8bb662",
    "slug": "bow-bag-charm",
    "old": {
      "name": "Bow Bag Charm",
      "description": "Add a vibrant touch to your favorite accessories with this handmade crochet bow charm, featuring a lively mix of bright colors and attached with a gold-tone clasp.",
      "seo_description": "Discover the handmade crochet bow charm featuring a lively mix of bright colors attached with a convenient gold-tone clasp for your accessories.",
      "materials": "Cotton and Acrylic Yarn blend",
      "dimensions": null,
      "included_items": "1 Charm",
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Colorful Crochet Bow Bag Charm"
      ]
    },
    "new": {
      "card": "Crochet Bow Bag Charm",
      "heading": "Crochet Bow Bag Charm – Handmade Multicolour Bow",
      "title": "Crochet Bow Bag Charm – Handmade Multicolour | Luvia",
      "meta": "Vibrant handmade crochet bow charm in a lively mix of colours. A pretty finishing touch for your favourite bag or accessories.",
      "description": "Add a vibrant touch to your favorite accessories with this handmade crochet bow charm, featuring a lively mix of bright colors and attached with a gold-tone clasp."
    }
  },
  {
    "id": "c444fad2-985a-4bb9-aa5f-380fd209f130",
    "slug": "onepiece-straw-hat-keychain",
    "old": {
      "name": "Onepiece Straw Hat Keychain",
      "description": "Accessorize your everyday keys with this delightful miniature yellow and red crochet hat inspired by the Onepiece comic series. It is attached securely to a sturdy metal split ring and chain for daily use.",
      "seo_description": "Discover the handmade Onepiece Straw Hat Keychain featuring a miniature yellow and red crochet hat attached to a sturdy metal split ring and chain.",
      "materials": "Acrylic Yarn, Key Chain",
      "dimensions": null,
      "included_items": "1 Key Chain",
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Handmade Crochet Straw Hat Keychain"
      ]
    },
    "new": {
      "card": "Crochet Straw Hat Keychain",
      "heading": "Crochet Mini Straw Hat Keychain – Yellow & Red",
      "title": "Crochet Mini Straw Hat Keychain – Handmade | Luvia",
      "meta": "Delightful miniature yellow and red handmade crochet straw hat keychain. A fun little gift for anime and comic fans.",
      "description": "Accessorize your everyday keys with this delightful miniature yellow and red crochet hat inspired by the Onepiece comic series. It is attached securely to a sturdy metal split ring and chain for daily use."
    }
  },
  {
    "id": "8ce75137-6c12-4c1e-b684-55a813130678",
    "slug": "emoji-keychain",
    "old": {
      "name": "Emoji Keychain",
      "description": "Brighten your daily essentials with this cheerful, handcrafted crochet keychain. Featuring vibrant yellow and pink tones alongside playful googly eyes, it is securely attached to a sturdy metal ring for easy everyday use.",
      "seo_description": "Discover the handmade Emoji Keychain featuring vibrant yellow and pink tones, playful googly eyes, and a sturdy metal ring to brighten your daily essentials.",
      "materials": "Crafted with acrylic yarn.",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Hand wash with mild shampoo.",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Emoji Keychain",
      "heading": "Crochet Emoji Keychain – Handmade Yellow & Pink Charm",
      "title": "Crochet Emoji Keychain – Handmade Gift | Luvia",
      "meta": "Cheerful handmade crochet emoji keychain in yellow and pink with playful googly eyes. A fun, affordable gift for friends.",
      "description": "Brighten your daily essentials with this cheerful, handcrafted crochet keychain. Featuring vibrant yellow and pink tones alongside playful googly eyes, it is securely attached to a sturdy metal ring for easy everyday use."
    }
  },
  {
    "id": "40990570-7258-4a03-a7fb-4ec892e19a75",
    "slug": "bell-anklet",
    "old": {
      "name": "Bell Anklet",
      "description": "A scalloped crochet anklet in emerald green, trimmed with tiny gold-tone bells for a soft jingle with every step. Lightweight and comfortable for daily or festive wear.",
      "seo_description": "Discover the Bell Anklet, a scalloped emerald green crochet anklet trimmed with tiny gold-tone bells for daily or festive wear.",
      "materials": "Cotton Yarn and Ghunghroo",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Bell Anklet",
      "heading": "Crochet Bell Anklet (Payal) – Emerald Green with Gold-Tone Bells",
      "title": "Crochet Bell Anklet (Payal) – Emerald Green | Luvia",
      "meta": "Handmade scalloped crochet anklet in emerald green with tiny gold-tone bells for a soft jingle with every step. Lightweight and comfortable.",
      "description": "A scalloped crochet anklet in emerald green, trimmed with tiny gold-tone bells for a soft jingle with every step. Lightweight and comfortable for daily or festive wear."
    }
  },
  {
    "id": "26c03387-c818-43b4-94c0-b186b1dca9e8",
    "slug": "beaded-cowrie-shell-anklet",
    "old": {
      "name": "Beaded & Cowrie Shell Anklet",
      "description": "Adorn your feet for Navratri and garba nights with these festive anklet styles. Choose between a vibrant red crochet anklet strung with rainbow beads or a striking black anklet trimmed with colourful cowrie shells. Sold separately, the price is for each individual piece.",
      "seo_description": "Discover handmade Beaded and Cowrie Shell Anklets featuring festive red and black crochet styles with colorful beads or shells for Navratri.",
      "materials": "Cotton Yarn an Beads/Kawri",
      "dimensions": null,
      "included_items": "1 Anklet",
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Beaded Cowrie Anklet",
      "heading": "Crochet Beaded & Cowrie Shell Anklet for Navratri & Garba",
      "title": "Crochet Cowrie Anklet for Navratri & Garba | Luvia",
      "meta": "Festive handmade crochet anklets for Navratri and garba nights, including a vibrant red anklet strung with rainbow beads.",
      "description": "Adorn your feet for Navratri and garba nights with these festive anklet styles. Choose between a vibrant red crochet anklet strung with rainbow beads or a striking black anklet trimmed with colourful cowrie shells. Sold separately, the price is for each individual piece."
    }
  },
  {
    "id": "9bbad526-40c8-48e6-9512-e11bd4f7db70",
    "slug": "evil-eye-anklet-navy-white",
    "old": {
      "name": "Evil Eye Anklet — Navy & White",
      "description": "Discover this crochet anklet in crisp navy and white, beautifully dotted with protective evil-eye beads. It is a modern accessory infused with a traditional touch, making it a wonderful addition to your festive dancing and celebrations.",
      "seo_description": "Shop the Navy and White Evil Eye Anklet featuring protective evil-eye beads. A modern handmade crochet accessory with a traditional touch for festivities.",
      "materials": "Cotton yarn and Evil eye beads",
      "dimensions": null,
      "included_items": "1 Anklet",
      "care_instructions": "Handwash with Mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Evil Eye Anklet",
      "heading": "Crochet Evil Eye Anklet – Navy & White",
      "title": "Crochet Evil Eye Anklet – Navy & White | Luvia",
      "meta": "Handmade crochet anklet in crisp navy and white, dotted with evil eye beads. A modern accessory with a traditional touch.",
      "description": "Discover this crochet anklet in crisp navy and white, beautifully dotted with protective evil-eye beads. It is a modern accessory infused with a traditional touch, making it a wonderful addition to your festive dancing and celebrations."
    }
  },
  {
    "id": "ef89682f-c88a-421d-ad82-22734c32f876",
    "slug": "kaudi-anklet",
    "old": {
      "name": "Kaudi Anklet",
      "description": "Adorn your ankles with this handcrafted crochet anklet featuring vibrant, colorful kaudi shells. Designed with a sturdy black crochet band, it adds a playful, bohemian touch to your everyday style.",
      "seo_description": "Discover the handmade Kaudi Anklet featuring vibrant colorful kaudi shells on a sturdy black crochet band for a bohemian touch.",
      "materials": "Cotton yarn and Kawri",
      "dimensions": null,
      "included_items": "1 Anklet",
      "care_instructions": "Hanwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Kaudi Anklet",
      "heading": "Crochet Kaudi Anklet – Colourful Shells on Black Band",
      "title": "Crochet Kaudi (Cowrie) Anklet – Handmade | Luvia",
      "meta": "Handcrafted crochet anklet with vibrant, colourful kaudi shells on a sturdy black crochet band. A bold handmade accessory.",
      "description": "Adorn your ankles with this handcrafted crochet anklet featuring vibrant, colorful kaudi shells. Designed with a sturdy black crochet band, it adds a playful, bohemian touch to your everyday style."
    }
  },
  {
    "id": "952aaf5e-30c6-46fd-b79f-fc6b820443c4",
    "slug": "sunflower-brooch",
    "old": {
      "name": "Sunflower Brooch",
      "description": "Add a sunny touch to your outfit with this handmade crochet sunflower brooch. Featuring golden layered petals, a rich brown centre, and a little green leaf, it easily pins onto a jacket, bag, or dupatta.",
      "seo_description": "Discover the Sunflower Brooch featuring golden layered petals, a rich brown centre, and a little green leaf to pin onto jackets, bags, or dupattas.",
      "materials": "Arylic yarn",
      "dimensions": null,
      "included_items": null,
      "care_instructions": "Handwash with mild shampoo",
      "variants": [
        "Standard"
      ]
    },
    "new": {
      "card": "Crochet Sunflower Brooch",
      "heading": "Crochet Sunflower Brooch – Handmade Golden Petals",
      "title": "Crochet Sunflower Brooch – Handmade Brooch Pin | Luvia",
      "meta": "Handmade crochet sunflower brooch with golden layered petals and a rich brown centre. Add a sunny touch to your outfit.",
      "description": "Add a sunny touch to your outfit with this handmade crochet sunflower brooch. Featuring golden layered petals, a rich brown centre, and a little green leaf, it easily pins onto a jacket, bag, or dupatta."
    }
  }
]$seo_copy$::jsonb;
  item jsonb;
  actual public.products%rowtype;
  variants jsonb;
  field text;
  decor_overview text := 'Welcome to Luvia Creations, where our Decor collection brings handcrafted warmth to your home. Lovingly handmade with acrylic yarn, these artisan crochet accents enhance everyday living spaces, pooja areas, and festive tables. Discover charming designs including the vibrant lotus flower decor, elegant red rose curtain tiebacks, and versatile rose and tulip mats. Keep small trinkets safe with our crochet flower tray and heart dish on your bedside or vanity table. Explore the collection and enrich your decor with handmade charm.';
begin
  perform 1 from public.categories where name = 'Decor' and overview = decor_overview for update;
  if not found then
    raise exception 'Decor collection copy changed since review; no copy was applied';
  end if;
  for item in select value from jsonb_array_elements(changes) order by value->>'id' loop
    select * into actual from public.products where id = (item->>'id')::uuid for update;
    if not found or actual.public_slug is distinct from item->>'slug' then
      raise exception 'Product missing or URL changed: %', item->>'slug';
    end if;
    if actual.card_name is not null or actual.seo_heading is not null or actual.seo_title is not null then
      raise exception 'Product already has edited search copy: %', item->>'slug';
    end if;
    foreach field in array array['name','description','seo_description','materials','dimensions','included_items','care_instructions'] loop
      if to_jsonb(actual)->field is distinct from item->'old'->field then
        raise exception 'Product % changed since review (field %); no copy was applied', item->>'slug', field;
      end if;
    end loop;
    perform id from public.product_variants where product_id = actual.id order by id for update;
    select coalesce(jsonb_agg(name order by name collate "C"), '[]'::jsonb) into variants
      from public.product_variants where product_id = actual.id;
    if variants is distinct from item->'old'->'variants' then
      raise exception 'Variants changed since review: %; no copy was applied', item->>'slug';
    end if;
  end loop;
  update public.products p
  set card_name = change_row.value->'new'->>'card',
      seo_heading = change_row.value->'new'->>'heading',
      seo_title = change_row.value->'new'->>'title',
      seo_description = change_row.value->'new'->>'meta',
      description = change_row.value->'new'->>'description'
  from jsonb_array_elements(changes) as change_row(value)
  where p.id = (change_row.value->>'id')::uuid;
  update public.categories
  set overview = replace(overview,
    'Keep small trinkets safe with our crochet flower tray and heart dish on your bedside or vanity table.',
    'Add a handmade touch to your space with our crochet flower decor and heart trinket dish.')
  where name = 'Decor';
end;
$apply$;

commit;
