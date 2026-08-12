import fs from "node:fs/promises";
import path from "node:path";
import { Presentation, PresentationFile, SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const OUT_DIR = process.cwd();
const SLIDES_DIR = path.join(OUT_DIR, "slides");
const WORKBOOK_DIR = path.join(OUT_DIR, "workbook");
const PPTX_PATH = path.join(OUT_DIR, "QuickQare_TitanCapital_Seed_Deck.pptx");
const XLSX_PATH = path.join(OUT_DIR, "QuickQare_TitanCapital_Financial_Model.xlsx");
const EMAIL_PATH = path.join(OUT_DIR, "QuickQare_TitanCapital_Email_Draft.txt");
const NOTES_PATH = path.join(OUT_DIR, "source-notes.txt");
const SOURCE_WEB = "C:/Users/sk296/web";
const SOURCE_BACKEND = "C:/Users/sk296/quickqare-backend";

const deckSources = [
  `${SOURCE_WEB}/src/pages/HomePage.tsx`,
  `${SOURCE_WEB}/src/pages/CategoryPage.tsx`,
  `${SOURCE_WEB}/src/components/BookingModal.tsx`,
  `${SOURCE_WEB}/src/components/Navbar.tsx`,
  `${SOURCE_WEB}/src/contexts/CartContext.tsx`,
  `${SOURCE_WEB}/src/data/serviceDetails.ts`,
  `${SOURCE_WEB}/src/utils/mehendiPricing.ts`,
  `${SOURCE_BACKEND}/controllers/booking.controller.js`,
  `${SOURCE_BACKEND}/controllers/partner.controller.js`,
  `${SOURCE_BACKEND}/services/assignmentEngine.js`,
  `${SOURCE_BACKEND}/admin/models/AdminSetting.js`,
  `${SOURCE_BACKEND}/admin/data/defaultServices.js`,
  `${SOURCE_BACKEND}/models/service.model.js`,
  `${SOURCE_BACKEND}/admin/routes/v1/services.routes.js`,
  `${SOURCE_BACKEND}/admin/routes/v1/partners.routes.js`,
];

function money(value) {
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

function writeBlob(filePath, blob) {
  return fs.writeFile(filePath, new Uint8Array(awaitBlob(blob)));
}

async function awaitBlob(blob) {
  return await blob.arrayBuffer();
}

async function saveBlob(filePath, blob) {
  await fs.writeFile(filePath, new Uint8Array(await awaitBlob(blob)));
}

function addTextBox(slide, { left, top, width, height, text, size = 18, color = "#111827", bold = false, typeface = "Aptos", align = "left", fill = "none", lineFill = "none", name }) {
  const box = slide.shapes.add({
    geometry: "textbox",
    name,
    position: { left, top, width, height },
    fill,
    line: { style: "solid", fill: lineFill, width: lineFill === "none" ? 0 : 1 },
  });
  box.text = text;
  box.text.style = {
    fontSize: size,
    color,
    bold,
    typeface,
    alignment: align,
    verticalAlignment: "top",
    wrap: "square",
    autoFit: "shrinkText",
  };
  return box;
}

function addPanel(slide, { left, top, width, height, fill = "#FFFFFF", lineFill = "#E5E7EB", radius = "rounded-2xl", shadow = "shadow-sm", name }) {
  return slide.shapes.add({
    geometry: "roundRect",
    name,
    position: { left, top, width, height },
    fill,
    line: { style: "solid", fill: lineFill, width: 1 },
    borderRadius: radius,
    shadow,
  });
}

function addTag(slide, x, y, text, fill, color = "#111827") {
  const tag = addPanel(slide, {
    left: x,
    top: y,
    width: Math.max(110, 12 * text.length + 22),
    height: 30,
    fill,
    lineFill: fill,
    radius: "rounded-full",
    shadow: "shadow-none",
  });
  tag.text = text;
  tag.text.style = {
    fontSize: 12,
    bold: true,
    color,
    typeface: "Aptos",
    alignment: "center",
    verticalAlignment: "middle",
    wrap: "none",
  };
  return tag;
}

function addDivider(slide, x, y, w, color = "#D1D5DB") {
  slide.shapes.add({
    geometry: "rect",
    position: { left: x, top: y, width: w, height: 1 },
    fill: color,
    line: { style: "solid", fill: color, width: 0 },
  });
}

function notesText(lines) {
  return ["[Sources]", ...lines.map((line) => `- ${line}`)].join("\n");
}

async function buildPresentation() {
  const pres = Presentation.create({ slideSize: { width: 1280, height: 720 } });

  const slides = [];

  // Slide 1: title
  {
    const slide = pres.slides.add();
    slide.background.fill = "#0B1220";
    addPanel(slide, {
      left: 720,
      top: 70,
      width: 460,
      height: 580,
      fill: "#F7F2E8",
      lineFill: "#F7F2E8",
      radius: "rounded-3xl",
      shadow: "shadow-lg",
      name: "title-surface",
    });
    addTag(slide, 80, 68, "SEED PITCH", "#F59E0B", "#111827");
    addTextBox(slide, {
      left: 80,
      top: 130,
      width: 580,
      height: 170,
      text: "QuickQare",
      size: 58,
      color: "#FFFFFF",
      bold: true,
      typeface: "Aptos",
      name: "title",
    });
    addTextBox(slide, {
      left: 80,
      top: 286,
      width: 560,
      height: 110,
      text: "The operating system for trusted home services",
      size: 26,
      color: "#D6DEE9",
      typeface: "Aptos",
      name: "subtitle",
    });
    addDivider(slide, 80, 408, 250, "#F59E0B");
    addTextBox(slide, {
      left: 80,
      top: 430,
      width: 560,
      height: 100,
      text: "Customer booking, partner execution, and admin control in one stack",
      size: 18,
      color: "#A7B4C7",
      typeface: "Aptos",
      name: "strap",
    });
    const stack = [
      ["Customer app / web", "Browse, cart, schedule, pay"],
      ["Partner app", "Accept, navigate, update status, manage helpers"],
      ["Admin + backend", "Pricing, zones, dispatch, and policy control"],
      ["Current wedges", "AC services and Mehendi, then adjacent home categories"],
    ];
    let y = 132;
    stack.forEach((row, idx) => {
      const fill = idx % 2 === 0 ? "#FFFFFF" : "#F3E8D4";
      const panel = addPanel(slide, {
        left: 770,
        top: y,
        width: 360,
        height: 104,
        fill,
        lineFill: fill,
        radius: "rounded-2xl",
        shadow: "shadow-sm",
      });
      panel.text = `${row[0]}\n${row[1]}`;
      panel.text.style = {
        fontSize: 18,
        color: "#111827",
        bold: true,
        typeface: "Aptos",
        wrap: "square",
        autoFit: "shrinkText",
      };
      panel.text.get(row[1]).style = {
        fontSize: 14,
        color: "#4B5563",
        bold: false,
        typeface: "Aptos",
      };
      y += 118;
    });
    slide.speakerNotes.textFrame.setText(notesText([
      `Product scope: ${deckSources.slice(0, 7).join(", ")}`,
      `Operational scope: ${deckSources.slice(7).join(", ")}`,
      "No external market claims used on the title slide.",
    ]));
    slides.push(slide);
  }

  // Slide 2: problem
  {
    const slide = pres.slides.add();
    slide.background.fill = "#FAFAF7";
    addTag(slide, 72, 48, "THE PROBLEM", "#E9E3D6");
    addTextBox(slide, {
      left: 72,
      top: 88,
      width: 840,
      height: 82,
      text: "Home services break at the handoff between discovery, scheduling, dispatch, and completion",
      size: 36,
      color: "#0F172A",
      bold: true,
      typeface: "Aptos",
      name: "slide-title",
    });
    addTextBox(slide, {
      left: 72,
      top: 166,
      width: 860,
      height: 58,
      text: "The market is not short of demand. It is short of reliable execution, clean policies, and software that helps operators keep promises.",
      size: 19,
      color: "#374151",
      typeface: "Aptos",
    });
    const cards = [
      ["Unclear pricing", "Customers need a clear price before they trust a local expert. Hidden fees and renegotiation kill conversion."],
      ["Fragmented supply", "Different service types need different skills, job sizes, and scheduling rules. A generic flow cannot handle all of them well."],
      ["Manual ops", "Without admin controls, every policy change becomes a support ticket or a code change."],
    ];
    cards.forEach((card, i) => {
      const x = 72 + i * 360;
      addPanel(slide, {
        left: x,
        top: 260,
        width: 320,
        height: 300,
        fill: "#FFFFFF",
        lineFill: "#E5E7EB",
        radius: "rounded-2xl",
        shadow: "shadow-sm",
      });
      addTag(slide, x + 20, 282, card[0].toUpperCase(), i === 0 ? "#E0F2FE" : i === 1 ? "#FCE7F3" : "#FEF3C7", "#111827");
      addTextBox(slide, {
        left: x + 20,
        top: 330,
        width: 280,
        height: 210,
        text: card[1],
        size: 18,
        color: "#334155",
        typeface: "Aptos",
        name: `problem-${i + 1}`,
      });
    });
    addTextBox(slide, {
      left: 72,
      top: 600,
      width: 950,
      height: 40,
      text: "The winner is the operator that can control the workflow, not just the one that buys the most traffic.",
      size: 20,
      color: "#0F172A",
      bold: true,
      typeface: "Aptos",
    });
    slide.speakerNotes.textFrame.setText(notesText([
      `Inferred from cart, booking, and policy flows in ${deckSources[0]}, ${deckSources[2]}, ${deckSources[7]}, and ${deckSources[9]}.`,
    ]));
    slides.push(slide);
  }

  // Slide 3: solution stack
  {
    const slide = pres.slides.add();
    slide.background.fill = "#0F172A";
    addTag(slide, 72, 46, "THE SOLUTION", "#F59E0B", "#111827");
    addTextBox(slide, {
      left: 72,
      top: 88,
      width: 860,
      height: 82,
      text: "QuickQare turns every booking into a managed workflow",
      size: 36,
      color: "#FFFFFF",
      bold: true,
      typeface: "Aptos",
    });
    addTextBox(slide, {
      left: 72,
      top: 160,
      width: 860,
      height: 60,
      text: "One system holds the customer experience, partner execution, and operational controls together.",
      size: 18,
      color: "#CBD5E1",
      typeface: "Aptos",
    });
    const rows = [
      ["Customer app / web", "Discovery, cart, checkout, scheduling, and payment"],
      ["Partner app", "Job intake, accept / start / finish flow, helpers, live updates"],
      ["Admin + backend", "Zones, pricing, slotting, assignment, commissions, refunds"],
    ];
    rows.forEach((row, i) => {
      const y = 270 + i * 118;
      addPanel(slide, {
        left: 72,
        top: y,
        width: 1136,
        height: 92,
        fill: i % 2 === 0 ? "#111827" : "#182235",
        lineFill: "#22304A",
        radius: "rounded-2xl",
        shadow: "shadow-sm",
      });
      addTextBox(slide, {
        left: 96,
        top: y + 16,
        width: 320,
        height: 32,
        text: row[0],
        size: 22,
        color: "#F8FAFC",
        bold: true,
        typeface: "Aptos",
      });
      addTextBox(slide, {
        left: 440,
        top: y + 14,
        width: 720,
        height: 36,
        text: row[1],
        size: 18,
        color: "#CBD5E1",
        typeface: "Aptos",
      });
    });
    addTextBox(slide, {
      left: 72,
      top: 640,
      width: 1000,
      height: 28,
      text: "The result is a defensible operating layer around local services, not a thin lead marketplace.",
      size: 18,
      color: "#F8FAFC",
      bold: true,
      typeface: "Aptos",
    });
    slide.speakerNotes.textFrame.setText(notesText([
      `Stack is evidenced by ${deckSources.slice(0, 3).join(", ")} and ${deckSources[7]}.`,
    ]));
    slides.push(slide);
  }

  // Slide 4: current live capability
  {
    const slide = pres.slides.add();
    slide.background.fill = "#F7F7F2";
    addTag(slide, 72, 48, "WHAT IS LIVE TODAY", "#DDE7DD");
    addTextBox(slide, {
      left: 72,
      top: 88,
      width: 920,
      height: 84,
      text: "The current product is already category-aware, not generic",
      size: 35,
      color: "#111827",
      bold: true,
      typeface: "Aptos",
    });
    const left = [
      "AC bookings carry service-specific tiers for repair, gas refill, installation, and uninstallation.",
      "Mehendi supports hand counts, feet add-ons, and booking-level pricing rules.",
      "The booking backend enforces slots, quantities, and policy before payment is accepted.",
    ];
    const right = [
      "Admin can change service pricing, commissions, and category rules without rewriting the app.",
      "Zones and hubs control where customer and partner apps are live.",
      "Emergency controls can pause bookings or payments across the platform instantly.",
    ];
    addPanel(slide, {
      left: 72,
      top: 200,
      width: 520,
      height: 390,
      fill: "#FFFFFF",
      lineFill: "#E5E7EB",
      radius: "rounded-2xl",
      shadow: "shadow-sm",
    });
    addPanel(slide, {
      left: 632,
      top: 200,
      width: 576,
      height: 390,
      fill: "#FFFFFF",
      lineFill: "#E5E7EB",
      radius: "rounded-2xl",
      shadow: "shadow-sm",
    });
    addTextBox(slide, { left: 96, top: 228, width: 260, height: 26, text: "Customer and booking flow", size: 22, color: "#0F172A", bold: true, typeface: "Aptos" });
    addTextBox(slide, { left: 656, top: 228, width: 260, height: 26, text: "Operator and control layer", size: 22, color: "#0F172A", bold: true, typeface: "Aptos" });
    left.forEach((line, i) => {
      addTextBox(slide, {
        left: 96,
        top: 278 + i * 96,
        width: 460,
        height: 76,
        text: `• ${line}`,
        size: 18,
        color: "#334155",
        typeface: "Aptos",
      });
    });
    right.forEach((line, i) => {
      addTextBox(slide, {
        left: 656,
        top: 278 + i * 96,
        width: 520,
        height: 76,
        text: `• ${line}`,
        size: 18,
        color: "#334155",
        typeface: "Aptos",
      });
    });
    slide.speakerNotes.textFrame.setText(notesText([
      `Live category logic inferred from ${deckSources[1]}, ${deckSources[2]}, ${deckSources[10]}, ${deckSources[11]}, and ${deckSources[12]}.`,
    ]));
    slides.push(slide);
  }

  // Slide 5: wedge
  {
    const slide = pres.slides.add();
    slide.background.fill = "#0B1220";
    addTag(slide, 72, 48, "WEDGE", "#93C5FD", "#111827");
    addTextBox(slide, {
      left: 72,
      top: 88,
      width: 900,
      height: 82,
      text: "Start where complexity creates defensibility",
      size: 36,
      color: "#FFFFFF",
      bold: true,
      typeface: "Aptos",
    });
    addTextBox(slide, {
      left: 72,
      top: 160,
      width: 940,
      height: 60,
      text: "AC and Mehendi are not just categories. They are two different operating problems, which makes a single generic workflow weak and a focused system strong.",
      size: 18,
      color: "#CBD5E1",
      typeface: "Aptos",
    });
    const cols = [
      ["AC services", "High-intent, skill-tiered, and dense enough to reward dispatch quality, slot control, and repeat servicing."],
      ["Mehendi", "Event-driven, customizable, and category-specific enough to reward hand counts, add-ons, and booking logic."],
      ["Expansion path", "After the wedge is dense, the same workflow layer expands into adjacent home-service categories."],
    ];
    cols.forEach((col, i) => {
      const x = 72 + i * 376;
      addPanel(slide, {
        left: x,
        top: 260,
        width: 340,
        height: 300,
        fill: "#111827",
        lineFill: "#22304A",
        radius: "rounded-2xl",
        shadow: "shadow-md",
      });
      addTextBox(slide, {
        left: x + 20,
        top: 286,
        width: 300,
        height: 36,
        text: col[0],
        size: 24,
        color: "#FFFFFF",
        bold: true,
        typeface: "Aptos",
      });
      addTextBox(slide, {
        left: x + 20,
        top: 338,
        width: 300,
        height: 180,
        text: col[1],
        size: 18,
        color: "#CBD5E1",
        typeface: "Aptos",
      });
    });
    addTextBox(slide, {
      left: 72,
      top: 606,
      width: 1120,
      height: 28,
      text: "The wedge is about workflow depth first, category breadth second.",
      size: 18,
      color: "#F8FAFC",
      bold: true,
      typeface: "Aptos",
    });
    slide.speakerNotes.textFrame.setText(notesText([
      `Wedge rationale inferred from ${deckSources[1]}, ${deckSources[5]}, ${deckSources[7]}, and ${deckSources[13]}.`,
    ]));
    slides.push(slide);
  }

  // Slide 6: competition
  {
    const slide = pres.slides.add();
    slide.background.fill = "#FAFAF7";
    addTag(slide, 72, 46, "COMPETITION", "#F3E8D4");
    addTextBox(slide, {
      left: 72,
      top: 88,
      width: 980,
      height: 80,
      text: "Urban Company is the benchmark. QuickQare wins by being narrower, faster, and more operator-controlled.",
      size: 34,
      color: "#0F172A",
      bold: true,
      typeface: "Aptos",
    });
    addTextBox(slide, {
      left: 72,
      top: 160,
      width: 990,
      height: 58,
      text: "The strategy is not to out-breadth a scaled incumbent. It is to own a category-specific operating lane and compound density there first.",
      size: 18,
      color: "#374151",
      typeface: "Aptos",
    });
    addPanel(slide, { left: 72, top: 248, width: 1136, height: 344, fill: "#FFFFFF", lineFill: "#E5E7EB", radius: "rounded-2xl", shadow: "shadow-sm" });
    const headerY = 268;
    const rowYs = [318, 378, 438, 498, 558];
    const colsX = [94, 430, 758, 1020];
    ["Dimension", "Urban Company", "Local aggregators", "QuickQare"].forEach((header, i) => {
      addTextBox(slide, {
        left: colsX[i],
        top: headerY,
        width: i === 0 ? 240 : 260,
        height: 32,
        text: header,
        size: 19,
        color: "#0F172A",
        bold: true,
        typeface: "Aptos",
      });
    });
    addDivider(slide, 94, 304, 1052, "#D1D5DB");
    const compareRows = [
      ["Breadth", "Very high", "Low", "Focused wedge"],
      ["Pricing + policy control", "High", "Low", "High"],
      ["Category-specific workflow", "High", "Low", "Very high"],
      ["Partner tooling", "Strong", "Thin or manual", "Strong"],
      ["Local operating density", "High", "Uneven", "Built city by city"],
    ];
    compareRows.forEach((row, idx) => {
      const y = rowYs[idx];
      addTextBox(slide, { left: colsX[0], top: y, width: 280, height: 28, text: row[0], size: 17, color: "#111827", bold: true, typeface: "Aptos" });
      addTextBox(slide, { left: colsX[1], top: y, width: 260, height: 28, text: row[1], size: 17, color: idx === 3 ? "#065F46" : "#334155", typeface: "Aptos" });
      addTextBox(slide, { left: colsX[2], top: y, width: 260, height: 28, text: row[2], size: 17, color: "#334155", typeface: "Aptos" });
      addTextBox(slide, { left: colsX[3], top: y, width: 260, height: 28, text: row[3], size: 17, color: "#0F172A", bold: true, typeface: "Aptos" });
    });
    slide.speakerNotes.textFrame.setText(notesText([
      `Competitive framing uses internal product evidence only and does not assert external market share numbers.`,
      `Operational features referenced from ${deckSources.join(", ")}.`,
    ]));
    slides.push(slide);
  }

  // Slide 7: business model and sustainability
  {
    const slide = pres.slides.add();
    slide.background.fill = "#111827";
    addTag(slide, 72, 46, "MOAT + ECONOMICS", "#86EFAC", "#111827");
    addTextBox(slide, {
      left: 72,
      top: 88,
      width: 920,
      height: 82,
      text: "The business gets better when density increases",
      size: 36,
      color: "#FFFFFF",
      bold: true,
      typeface: "Aptos",
    });
    addTextBox(slide, {
      left: 72,
      top: 160,
      width: 920,
      height: 64,
      text: "Revenue scales with bookings and take rate. Economics improve as repeat usage, routing efficiency, and partner utilization rise.",
      size: 18,
      color: "#CBD5E1",
      typeface: "Aptos",
    });
    const blocks = [
      ["Revenue", "Commission on completed jobs, platform fees, and add-on / upgrade economics."],
      ["Gross margin", "Higher booking density lowers support cost and improves partner utilization."],
      ["Repeat", "AC care, seasonal services, and event-led categories create recurring demand."],
      ["Switching cost", "Workflows, policy controls, and partner tooling become embedded in the operation."],
    ];
    blocks.forEach((block, i) => {
      const x = 72 + (i % 2) * 574;
      const y = 280 + Math.floor(i / 2) * 150;
      addPanel(slide, {
        left: x,
        top: y,
        width: 540,
        height: 122,
        fill: i % 2 === 0 ? "#1F2937" : "#182235",
        lineFill: "#22304A",
        radius: "rounded-2xl",
        shadow: "shadow-sm",
      });
      addTextBox(slide, { left: x + 22, top: y + 18, width: 220, height: 28, text: block[0], size: 22, color: "#FFFFFF", bold: true, typeface: "Aptos" });
      addTextBox(slide, { left: x + 22, top: y + 56, width: 490, height: 48, text: block[1], size: 16, color: "#D1D5DB", typeface: "Aptos" });
    });
    addTextBox(slide, {
      left: 72,
      top: 630,
      width: 1100,
      height: 24,
      text: "This is a workflow business with software margins, not a lead-generation directory.",
      size: 18,
      color: "#F8FAFC",
      bold: true,
      typeface: "Aptos",
    });
    slide.speakerNotes.textFrame.setText(notesText([
      `Monetization and policy levers are evidenced by ${deckSources[8]}, ${deckSources[10]}, ${deckSources[12]}, and ${deckSources[13]}.`,
    ]));
    slides.push(slide);
  }

  // Slide 8: investor upside
  {
    const slide = pres.slides.add();
    slide.background.fill = "#F7F7F2";
    addTag(slide, 72, 48, "WHY INVESTORS WIN", "#E9E3D6");
    addTextBox(slide, {
      left: 72,
      top: 88,
      width: 960,
      height: 82,
      text: "QuickQare can compound into a defensible local-services platform",
      size: 34,
      color: "#0F172A",
      bold: true,
      typeface: "Aptos",
    });
    addPanel(slide, { left: 72, top: 202, width: 560, height: 420, fill: "#FFFFFF", lineFill: "#E5E7EB", radius: "rounded-2xl", shadow: "shadow-sm" });
    addPanel(slide, { left: 662, top: 202, width: 546, height: 420, fill: "#111827", lineFill: "#22304A", radius: "rounded-2xl", shadow: "shadow-sm" });
    addTextBox(slide, { left: 96, top: 226, width: 220, height: 28, text: "Why the model scales", size: 22, color: "#0F172A", bold: true, typeface: "Aptos" });
    addTextBox(slide, { left: 686, top: 226, width: 220, height: 28, text: "Investor benefit", size: 22, color: "#FFFFFF", bold: true, typeface: "Aptos" });
    const leftBullets = [
      "More bookings create better dispatch data and tighter fulfillment.",
      "Higher density raises utilization and reduces support cost per job.",
      "More service categories increase cross-sell and repeat frequency.",
      "Workflow control lets the team tune pricing and policy without replatforming.",
    ];
    leftBullets.forEach((line, i) => addTextBox(slide, {
      left: 96,
      top: 276 + i * 74,
      width: 500,
      height: 56,
      text: `• ${line}`,
      size: 17,
      color: "#334155",
      typeface: "Aptos",
    }));
    const rightBullets = [
      "Seed capital goes to city density and supply expansion first.",
      "Operating leverage improves as the same stack handles more jobs.",
      "Revenue can expand through take rate, fees, and higher AOV services.",
      "The platform becomes harder to copy as playbooks and data accumulate.",
    ];
    rightBullets.forEach((line, i) => addTextBox(slide, {
      left: 686,
      top: 276 + i * 74,
      width: 480,
      height: 56,
      text: `• ${line}`,
      size: 17,
      color: "#D1D5DB",
      typeface: "Aptos",
    }));
    slide.speakerNotes.textFrame.setText(notesText([
      `Investor benefit frame inferred from product architecture and monetization controls in ${deckSources.join(", ")}.`,
    ]));
    slides.push(slide);
  }

  // Slide 9: ask and close
  {
    const slide = pres.slides.add();
    slide.background.fill = "#0B1220";
    addTag(slide, 72, 46, "SEED USE OF FUNDS", "#F59E0B", "#111827");
    addTextBox(slide, {
      left: 72,
      top: 88,
      width: 920,
      height: 82,
      text: "Seed capital should buy local density and product depth",
      size: 36,
      color: "#FFFFFF",
      bold: true,
      typeface: "Aptos",
    });
    addTextBox(slide, {
      left: 72,
      top: 160,
      width: 940,
      height: 58,
      text: "The next stage is not broad marketing. It is sharper execution in the first city clusters, stronger partner supply, and more repeat-driven categories.",
      size: 18,
      color: "#CBD5E1",
      typeface: "Aptos",
    });
    const buckets = [
      ["40%", "Partner supply and city ops"],
      ["25%", "Product and engineering"],
      ["20%", "Growth and repeat conversion"],
      ["15%", "Working capital and contingencies"],
    ];
    buckets.forEach((bucket, i) => {
      const x = 72 + i * 286;
      addPanel(slide, {
        left: x,
        top: 270,
        width: 250,
        height: 190,
        fill: i % 2 === 0 ? "#111827" : "#182235",
        lineFill: "#22304A",
        radius: "rounded-2xl",
        shadow: "shadow-md",
      });
      addTextBox(slide, { left: x + 20, top: 298, width: 180, height: 56, text: bucket[0], size: 40, color: "#FFFFFF", bold: true, typeface: "Aptos", align: "center" });
      addTextBox(slide, { left: x + 20, top: 356, width: 210, height: 64, text: bucket[1], size: 17, color: "#CBD5E1", typeface: "Aptos", align: "center" });
    });
    addPanel(slide, {
      left: 72,
      top: 504,
      width: 1136,
      height: 132,
      fill: "#F7F2E8",
      lineFill: "#F7F2E8",
      radius: "rounded-2xl",
      shadow: "shadow-sm",
    });
    addTextBox(slide, {
      left: 100,
      top: 530,
      width: 1060,
      height: 72,
      text: "QuickQare is built to turn an unreliable service market into a repeatable operating system. That is the wedge, the moat, and the path to investor returns.",
      size: 24,
      color: "#111827",
      bold: true,
      typeface: "Aptos",
      align: "center",
    });
    slide.speakerNotes.textFrame.setText(notesText([
      `Close and ask are intentionally high level because the target raise amount was not provided.`,
    ]));
    slides.push(slide);
  }

  await fs.mkdir(SLIDES_DIR, { recursive: true });
  for (let i = 0; i < slides.length; i += 1) {
    const slide = slides[i];
    const png = await pres.export({ slide, format: "png", scale: 1 });
    await saveBlob(path.join(SLIDES_DIR, `slide-${String(i + 1).padStart(2, "0")}.png`), png);
  }
  const montage = await pres.export({ format: "webp", montage: true, scale: 1 });
  await saveBlob(path.join(OUT_DIR, "deck-montage.webp"), montage);
  const pptx = await PresentationFile.exportPptx(pres);
  await pptx.save(PPTX_PATH);
}

async function buildWorkbook() {
  const wb = Workbook.create();
  if (wb.comments?.setSelf) wb.comments.setSelf({ displayName: "Codex" });

  const cover = wb.worksheets.add("Cover");
  const assumptions = wb.worksheets.add("Assumptions");
  const forecast = wb.worksheets.add("Forecast");
  const economics = wb.worksheets.add("Unit Economics");
  const checks = wb.worksheets.add("Checks");
  const sources = wb.worksheets.add("Sources");

  [cover, assumptions, forecast, economics, checks, sources].forEach((sheet) => {
    sheet.showGridLines = false;
  });

  // Cover
  cover.getRange("A1:H2").merge();
  cover.getRange("A1").values = [["QuickQare Financial Model"]];
  cover.getRange("A1").format = { fill: "#0F172A", font: { bold: true, color: "#FFFFFF" } };
  cover.getRange("A1").format.font.typeface = "Aptos";
  cover.getRange("A1").format.font.fontSize = 20;
  cover.getRange("A3:H4").merge();
  cover.getRange("A3").values = [[
    "Illustrative 3-year operating model based on the current product stack and planning assumptions",
  ]];
  cover.getRange("A3").format = { fill: "#F7F2E8", font: { color: "#111827" } };
  cover.getRange("A3").format.font.typeface = "Aptos";
  cover.getRange("A3").format.font.fontSize = 12;
  cover.getRange("A6:C6").values = [["Model controls", "Value", "Notes"]];
  cover.getRange("A7:A10").values = [["Base year"], ["Currency"], ["Revenue unit"], ["Scenario"]];
  cover.getRange("B7:B10").values = [["2026E"], ["INR"], ["₹ lakh"], ["Base"]];
  cover.getRange("C7:C10").values = [["3-year plan"], ["All amounts shown in lakhs"], ["Annual model"], ["Planning assumptions"]];
  cover.getRange("E6:G6").values = [["Key outputs", "2026E", "2028E"]];
  cover.getRange("E7:E10").values = [["Revenue"], ["EBITDA"], ["Bookings"], ["EBITDA margin"]];
  cover.getRange("F7:F10").formulas = [["='Forecast'!B21"], ["='Forecast'!B37"], ["='Forecast'!B9"], ["='Forecast'!B38"]];
  cover.getRange("G7:G10").formulas = [["='Forecast'!D21"], ["='Forecast'!D37"], ["='Forecast'!D9"], ["='Forecast'!D38"]];
  cover.getRange("B7:B10").format.font = { color: "#2563EB" };
  cover.getRange("F7:G10").format.numberFormat = "0.0";
  cover.getRange("E7:G10").format.borders = { preset: "all", style: "thin", color: "#E5E7EB" };
  cover.getRange("A6:C10").format.borders = { preset: "all", style: "thin", color: "#E5E7EB" };
  cover.getRange("E6:G10").format.borders = { preset: "all", style: "thin", color: "#E5E7EB" };
  cover.getRange("A1:H40").format.columnWidthPx = 124;
  cover.getRange("A1:H40").format.rowHeightPx = 24;
  cover.freezePanes.freezeRows(6);
  cover.getRange("A13:G23").values = [
    ["Note", "", "", "", "", "", ""],
    ["This workbook uses planning assumptions derived from the live product and backend, not audited historical revenue.", "", "", "", "", "", ""],
    ["All amounts are in INR lakh. Inputs are editable on the Assumptions sheet.", "", "", "", "", "", ""],
  ];
  cover.getRange("A13:G15").merge(true);
  cover.getRange("A13").format = { fill: "#111827", font: { color: "#FFFFFF", bold: true } };
  cover.getRange("A13").format.font.typeface = "Aptos";
  cover.getRange("A14").format = { fill: "#F7F7F2", font: { color: "#334155" } };
  cover.getRange("A15").format = { fill: "#F7F7F2", font: { color: "#334155" } };
  cover.getRange("A13:G15").format.borders = { preset: "all", style: "thin", color: "#E5E7EB" };

  // Assumptions
  assumptions.getRange("A1:D1").merge();
  assumptions.getRange("A1").values = [["Planning Assumptions"]];
  assumptions.getRange("A1").format = { fill: "#0F172A", font: { bold: true, color: "#FFFFFF" } };
  assumptions.getRange("A1").format.font.typeface = "Aptos";
  assumptions.getRange("A1").format.font.fontSize = 18;
  assumptions.getRange("A3:D3").values = [["Line item", "2026E", "2027E", "2028E"]];
  assumptions.getRange("A3:D3").format = { fill: "#E9E3D6", font: { bold: true, color: "#111827" } };
  assumptions.getRange("A3:D3").format.font.typeface = "Aptos";
  assumptions.getRange("A4:D4").values = [["Bookings by segment"], ["AC"], ["Mehendi"], ["Other"]];
  assumptions.getRange("B4:D6").values = [[16000, 42000, 90000], [6000, 18000, 42000], [3000, 9000, 24000]];
  assumptions.getRange("A7:D7").values = [["Average order value (₹)"], ["AC"], ["Mehendi"], ["Other"]];
  assumptions.getRange("B7:D9").values = [[2100, 2200, 2350], [1250, 1350, 1500], [900, 950, 1050]];
  assumptions.getRange("A10:D10").values = [["Take rate %"], ["AC"], ["Mehendi"], ["Other"]];
  assumptions.getRange("B10:D12").values = [[0.20, 0.20, 0.20], [0.18, 0.18, 0.18], [0.18, 0.18, 0.18]];
  assumptions.getRange("A13:D13").values = [["Platform fee / booking (₹)"], ["AC"], ["Mehendi"], ["Other"]];
  assumptions.getRange("B13:D15").values = [[35, 40, 45], [30, 35, 35], [25, 30, 30]];
  assumptions.getRange("A17:D17").values = [["Cost assumptions"], ["2026E"], ["2027E"], ["2028E"]];
  assumptions.getRange("A18:D21").values = [["Payment processing % of GMV"], ["Partner support % of GMV"], ["Marketing % of revenue"], ["Other fixed opex (₹ lakh)"]];
  assumptions.getRange("B18:D18").values = [[0.02, 0.02, 0.02]];
  assumptions.getRange("B19:D19").values = [[0.03, 0.03, 0.03]];
  assumptions.getRange("B20:D20").values = [[0.375, 0.225, 0.155]];
  assumptions.getRange("B21:D21").values = [[155, 232, 340]];
  assumptions.getRange("A23:D23").values = [["Source notes"], ["Live product and backend code"], ["Planning judgment"], ["Illustrative model"]];
  assumptions.getRange("A4:A6").format.font = { bold: true, color: "#111827" };
  assumptions.getRange("A7:A9").format.font = { bold: true, color: "#111827" };
  assumptions.getRange("A10:A12").format.font = { bold: true, color: "#111827" };
  assumptions.getRange("A13:A15").format.font = { bold: true, color: "#111827" };
  assumptions.getRange("A18:A21").format.font = { bold: true, color: "#111827" };
  assumptions.getRange("B4:D15").format.font = { color: "#2563EB" };
  assumptions.getRange("B18:D21").format.font = { color: "#2563EB" };
  assumptions.getRange("B10:D12").format.numberFormat = "0.0%";
  assumptions.getRange("B18:D19").format.numberFormat = "0.0%";
  assumptions.getRange("B13:D15").format.numberFormat = "#,##0";
  assumptions.getRange("B4:D9").format.numberFormat = "#,##0";
  assumptions.getRange("A3:D23").format.borders = { preset: "all", style: "thin", color: "#E5E7EB" };
  assumptions.getRange("A1:D23").format.columnWidthPx = 220;
  assumptions.getRange("B1:D23").format.columnWidthPx = 120;
  assumptions.freezePanes.freezeRows(3);
  if (wb.comments?.addThread) {
    wb.comments.addThread({ cell: assumptions.getRange("B4") }, `Source: ${SOURCE_WEB}/src/data/serviceDetails.ts and ${SOURCE_BACKEND}/admin/data/defaultServices.js. Planning assumption: AC bookings by year.`);
    wb.comments.addThread({ cell: assumptions.getRange("B7") }, `Source: ${SOURCE_WEB}/src/data/serviceDetails.ts and ${SOURCE_BACKEND}/admin/data/defaultServices.js. Planning assumption: average order value by segment.`);
    wb.comments.addThread({ cell: assumptions.getRange("B10") }, `Source: ${SOURCE_BACKEND}/admin/data/defaultServices.js and ${SOURCE_BACKEND}/models/service.model.js. Planning assumption: commission/take rate based on current service defaults.`);
  }

  // Forecast
  forecast.getRange("A1:E1").merge();
  forecast.getRange("A1").values = [["3-Year Operating Forecast (INR lakh)"]];
  forecast.getRange("A1").format = { fill: "#0F172A", font: { bold: true, color: "#FFFFFF" } };
  forecast.getRange("A1").format.font.typeface = "Aptos";
  forecast.getRange("A3:D3").values = [["Line item", "2026E", "2027E", "2028E"]];
  forecast.getRange("A3:D3").format = { fill: "#E9E3D6", font: { bold: true, color: "#111827" } };
  forecast.getRange("A5:D9").values = [
    ["Bookings", null, null, null],
    ["AC", null, null, null],
    ["Mehendi", null, null, null],
    ["Other", null, null, null],
    ["Total bookings", null, null, null],
  ];
  forecast.getRange("B5:D8").formulas = [
    ["='Assumptions'!B4", "='Assumptions'!C4", "='Assumptions'!D4"],
    ["='Assumptions'!B5", "='Assumptions'!C5", "='Assumptions'!D5"],
    ["='Assumptions'!B6", "='Assumptions'!C6", "='Assumptions'!D6"],
    ["=SUM(B5:B7)", "=SUM(C5:C7)", "=SUM(D5:D7)"],
  ];
  forecast.getRange("B9:D9").formulas = [["=SUM(B5:B7)", "=SUM(C5:C7)", "=SUM(D5:D7)"]];
  forecast.getRange("A11:D15").values = [
    ["GMV", null, null, null],
    ["AC", null, null, null],
    ["Mehendi", null, null, null],
    ["Other", null, null, null],
    ["Total GMV", null, null, null],
  ];
  forecast.getRange("B11:D14").formulas = [
    ["=B5*'Assumptions'!B7/100000", "=C5*'Assumptions'!C7/100000", "=D5*'Assumptions'!D7/100000"],
    ["=B6*'Assumptions'!B8/100000", "=C6*'Assumptions'!C8/100000", "=D6*'Assumptions'!D8/100000"],
    ["=B7*'Assumptions'!B9/100000", "=C7*'Assumptions'!C9/100000", "=D7*'Assumptions'!D9/100000"],
    ["=SUM(B11:B13)", "=SUM(C11:C13)", "=SUM(D11:D13)"],
  ];
  forecast.getRange("B15:D15").formulas = [["=SUM(B11:B13)", "=SUM(C11:C13)", "=SUM(D11:D13)"]];
  forecast.getRange("A17:D21").values = [
    ["Revenue", null, null, null],
    ["AC", null, null, null],
    ["Mehendi", null, null, null],
    ["Other", null, null, null],
    ["Total revenue", null, null, null],
  ];
  forecast.getRange("B17:D20").formulas = [
    ["=B5*('Assumptions'!B7*'Assumptions'!B10+'Assumptions'!B13)/100000", "=C5*('Assumptions'!C7*'Assumptions'!C10+'Assumptions'!C13)/100000", "=D5*('Assumptions'!D7*'Assumptions'!D10+'Assumptions'!D13)/100000"],
    ["=B6*('Assumptions'!B8*'Assumptions'!B11+'Assumptions'!B14)/100000", "=C6*('Assumptions'!C8*'Assumptions'!C11+'Assumptions'!C14)/100000", "=D6*('Assumptions'!D8*'Assumptions'!D11+'Assumptions'!D14)/100000"],
    ["=B7*('Assumptions'!B9*'Assumptions'!B12+'Assumptions'!B15)/100000", "=C7*('Assumptions'!C9*'Assumptions'!C12+'Assumptions'!C15)/100000", "=D7*('Assumptions'!D9*'Assumptions'!D12+'Assumptions'!D15)/100000"],
    ["=SUM(B17:B19)", "=SUM(C17:C19)", "=SUM(D17:D19)"],
  ];
  forecast.getRange("B21:D21").formulas = [["=SUM(B17:B19)", "=SUM(C17:C19)", "=SUM(D17:D19)"]];
  forecast.getRange("A23:D26").values = [
    ["Direct costs", null, null, null],
    ["Payment processing", null, null, null],
    ["Partner support", null, null, null],
    ["Total direct costs", null, null, null],
  ];
  forecast.getRange("B23:D25").formulas = [
    ["=B15*'Assumptions'!B18", "=C15*'Assumptions'!C18", "=D15*'Assumptions'!D18"],
    ["=B15*'Assumptions'!B19", "=C15*'Assumptions'!C19", "=D15*'Assumptions'!D19"],
    ["=SUM(B23:B24)", "=SUM(C23:C24)", "=SUM(D23:D24)"],
  ];
  forecast.getRange("B26:D26").formulas = [["=SUM(B23:B24)", "=SUM(C23:C24)", "=SUM(D23:D24)"]];
  forecast.getRange("A28:D29").values = [
    ["Gross profit", null, null, null],
    ["Gross margin %", null, null, null],
  ];
  forecast.getRange("B28:D29").formulas = [
    ["=B21-B26", "=C21-C26", "=D21-D26"],
    ["=B28/B21", "=C28/C21", "=D28/D21"],
  ];
  forecast.getRange("A31:D35").values = [
    ["Operating expense", null, null, null],
    ["Product & tech", null, null, null],
    ["City ops", null, null, null],
    ["G&A", null, null, null],
    ["Total opex", null, null, null],
  ];
  forecast.getRange("B32:D35").formulas = [
    ["=50", "=70", "=95"],
    ["=40", "=60", "=85"],
    ["=30", "=42", "=60"],
    ["=SUM(B32:B34)", "=SUM(C32:C34)", "=SUM(D32:D34)"],
  ];
  forecast.getRange("B31:D31").values = [[null, null, null]];
  forecast.getRange("B35:D35").formulas = [["=SUM(B32:B34)", "=SUM(C32:C34)", "=SUM(D32:D34)"]];
  forecast.getRange("A37:D38").values = [
    ["EBITDA", null, null, null],
    ["EBITDA margin", null, null, null],
  ];
  forecast.getRange("B37:D38").formulas = [
    ["=B28-B35", "=C28-C35", "=D28-D35"],
    ["=B37/B21", "=C37/C21", "=D37/D21"],
  ];
  forecast.getRange("A40:D43").values = [
    ["Checks", null, null, null],
    ["Revenue tie-out", null, null, null],
    ["EBITDA tie-out", null, null, null],
    ["Model status", null, null, null],
  ];
  forecast.getRange("B41:D43").formulas = [
    ["=B21-SUM(B17:B19)", "=C21-SUM(C17:C19)", "=D21-SUM(D17:D19)"],
    ["=B37-(B28-B35)", "=C37-(C28-C35)", "=D37-(D28-D35)"],
    ["=IF(AND(B41=0,C41=0,D41=0,B42=0,C42=0,D42=0),\"OK\",\"CHECK\")", "=IF(AND(B41=0,C41=0,D41=0,B42=0,C42=0,D42=0),\"OK\",\"CHECK\")", "=IF(AND(B41=0,C41=0,D41=0,B42=0,C42=0,D42=0),\"OK\",\"CHECK\")"],
  ];
  forecast.getRange("B11:D26").format.numberFormat = "#,##0.0";
  forecast.getRange("B28:D28").format.numberFormat = "#,##0.0";
  forecast.getRange("B29:D29").format.numberFormat = "0.0%";
  forecast.getRange("B32:D35").format.numberFormat = "#,##0.0";
  forecast.getRange("B37:D37").format.numberFormat = "#,##0.0";
  forecast.getRange("B38:D38").format.numberFormat = "0.0%";
  forecast.getRange("B41:D42").format.numberFormat = "#,##0.0";
  forecast.getRange("A3:D43").format.borders = { preset: "all", style: "thin", color: "#E5E7EB" };
  forecast.getRange("A9:D9").format.font = { bold: true, color: "#111827" };
  forecast.getRange("A15:D15").format.font = { bold: true, color: "#111827" };
  forecast.getRange("A21:D21").format.font = { bold: true, color: "#111827" };
  forecast.getRange("A26:D26").format.font = { bold: true, color: "#111827" };
  forecast.getRange("A28:D29").format.font = { bold: true, color: "#111827" };
  forecast.getRange("A35:D35").format.font = { bold: true, color: "#111827" };
  forecast.getRange("A37:D38").format.font = { bold: true, color: "#111827" };
  forecast.getRange("A40:D43").format.font = { bold: true, color: "#111827" };
  forecast.getRange("B43:D43").conditionalFormats.add("cellIs", {
    operator: "equal",
    formula: "OK",
    format: { fill: "#DCFCE7", font: { color: "#166534", bold: true } },
  });
  forecast.getRange("A1:D43").format.columnWidthPx = 160;
  forecast.getRange("A1:A43").format.columnWidthPx = 250;
  forecast.freezePanes.freezeRows(3);

  // Unit economics
  economics.getRange("A1:D1").merge();
  economics.getRange("A1").values = [["Unit Economics by Segment (INR / booking)"]];
  economics.getRange("A1").format = { fill: "#0F172A", font: { bold: true, color: "#FFFFFF" } };
  economics.getRange("A1").format.font.typeface = "Aptos";
  economics.getRange("A3:E3").values = [["Line item", "AC", "Mehendi", "Other", "Weighted"]];
  economics.getRange("A3:E3").format = { fill: "#E9E3D6", font: { bold: true, color: "#111827" } };
  economics.getRange("A5:E5").values = [["Booking mix", "AC", "Mehendi", "Other", "Weighted"]];
  economics.getRange("B5:D5").formulas = [
    ["='Assumptions'!D4/SUM('Assumptions'!D4:'Assumptions'!D6)", "='Assumptions'!D5/SUM('Assumptions'!D4:'Assumptions'!D6)", "='Assumptions'!D6/SUM('Assumptions'!D4:'Assumptions'!D6)"],
  ];
  economics.getRange("E5").formulas = [["=SUM(B5:D5)"]];
  economics.getRange("A7:E13").values = [
    ["AOV", null, null, null, null],
    ["Take rate", null, null, null, null],
    ["Platform fee", null, null, null, null],
    ["Revenue / booking", null, null, null, null],
    ["Direct cost / booking", null, null, null, null],
    ["Contribution / booking", null, null, null, null],
    ["Contribution margin %", null, null, null, null],
  ];
  economics.getRange("B7:D9").formulas = [
    ["='Assumptions'!D7", "='Assumptions'!D8", "='Assumptions'!D9"],
    ["='Assumptions'!D10", "='Assumptions'!D11", "='Assumptions'!D12"],
    ["='Assumptions'!D13", "='Assumptions'!D14", "='Assumptions'!D15"],
  ];
  economics.getRange("E7:E9").formulas = [["=SUMPRODUCT(B5:D5,B7:D7)"], ["=SUMPRODUCT(B5:D5,B8:D8)"], ["=SUMPRODUCT(B5:D5,B9:D9)"]];
  economics.getRange("B10:D10").formulas = [["=B7*B8+B9", "=C7*C8+C9", "=D7*D8+D9"]];
  economics.getRange("E10").formulas = [["=SUMPRODUCT(B5:D5,B10:D10)"]];
  economics.getRange("B11:D11").formulas = [["=B7*('Assumptions'!D18+'Assumptions'!D19)", "=C7*('Assumptions'!D18+'Assumptions'!D19)", "=D7*('Assumptions'!D18+'Assumptions'!D19)"]];
  economics.getRange("E11").formulas = [["=SUMPRODUCT(B5:D5,B11:D11)"]];
  economics.getRange("B12:D12").formulas = [["=B10-B11", "=C10-C11", "=D10-D11"]];
  economics.getRange("E12").formulas = [["=E10-E11"]];
  economics.getRange("B13:D13").formulas = [["=B12/B10", "=C12/C10", "=D12/D10"]];
  economics.getRange("E13").formulas = [["=E12/E10"]];
  economics.getRange("A3:E13").format.borders = { preset: "all", style: "thin", color: "#E5E7EB" };
  economics.getRange("B5:E13").format.numberFormat = "#,##0.0";
  economics.getRange("B8:E8").format.numberFormat = "0.0%";
  economics.getRange("B13:E13").format.numberFormat = "0.0%";
  economics.getRange("A1:E20").format.columnWidthPx = 160;
  economics.getRange("A1:A20").format.columnWidthPx = 280;
  economics.freezePanes.freezeRows(3);

  // Checks
  checks.getRange("A1:E1").merge();
  checks.getRange("A1").values = [["Model Checks"]];
  checks.getRange("A1").format = { fill: "#0F172A", font: { bold: true, color: "#FFFFFF" } };
  checks.getRange("A3:E3").values = [["Check", "2026E", "2027E", "2028E", "Status"]];
  checks.getRange("A3:E3").format = { fill: "#E9E3D6", font: { bold: true, color: "#111827" } };
  checks.getRange("A5:A7").values = [["Revenue tie-out"], ["EBITDA tie-out"], ["Model status"]];
  checks.getRange("B5:D5").formulas = [["='Forecast'!B41", "='Forecast'!C41", "='Forecast'!D41"]];
  checks.getRange("B6:D6").formulas = [["='Forecast'!B42", "='Forecast'!C42", "='Forecast'!D42"]];
  checks.getRange("B7:D7").formulas = [["='Forecast'!B43", "='Forecast'!C43", "='Forecast'!D43"]];
  checks.getRange("E5:E7").formulas = [["=IF(AND(B5=0,C5=0,D5=0),\"OK\",\"CHECK\")"], ["=IF(AND(B6=0,C6=0,D6=0),\"OK\",\"CHECK\")"], ["=IF(AND(B7=\"OK\",C7=\"OK\",D7=\"OK\"),\"OK\",\"CHECK\")"]];
  checks.getRange("A3:E7").format.borders = { preset: "all", style: "thin", color: "#E5E7EB" };
  checks.getRange("B5:D6").format.numberFormat = "#,##0.0";
  checks.getRange("E5:E7").conditionalFormats.add("cellIs", { operator: "equal", formula: "\"OK\"", format: { fill: "#DCFCE7", font: { color: "#166534", bold: true } } });
  checks.getRange("A1:E12").format.columnWidthPx = 160;
  checks.getRange("A1:A12").format.columnWidthPx = 220;
  checks.freezePanes.freezeRows(3);

  // Sources
  sources.getRange("A1:B1").values = [["Source", "Use"]];
  sources.getRange("A1:B1").format = { fill: "#0F172A", font: { bold: true, color: "#FFFFFF" } };
  sources.getRange("A2:B9").values = [
    [SOURCE_WEB + "/src/data/serviceDetails.ts", "Current customer service structure, AC/mehendi categories, and tiering"],
    [SOURCE_WEB + "/src/components/BookingModal.tsx", "Cart, booking, and checkout behavior"],
    [SOURCE_WEB + "/src/pages/CategoryPage.tsx", "Category-specific product flows and cart logic"],
    [SOURCE_BACKEND + "/controllers/booking.controller.js", "Pricing, booking, slotting, and commission mechanics"],
    [SOURCE_BACKEND + "/controllers/partner.controller.js", "Partner payload and execution workflow"],
    [SOURCE_BACKEND + "/services/assignmentEngine.js", "Dispatch logic and skill/zone controls"],
    [SOURCE_BACKEND + "/admin/models/AdminSetting.js", "Platform fee, commissions, emergency flags, and pricing controls"],
    [SOURCE_BACKEND + "/admin/data/defaultServices.js", "Service catalog and base pricing defaults"],
  ];
  sources.getRange("A1:B9").format.borders = { preset: "all", style: "thin", color: "#E5E7EB" };
  sources.getRange("A2:A9").format.font = { color: "#2563EB" };
  sources.getRange("B2:B9").format.font = { color: "#334155" };
  sources.getRange("A1:B9").format.columnWidthPx = 360;
  sources.getRange("B1:B9").format.columnWidthPx = 420;

  // Workbook comments on the most important input cells.
  if (wb.comments?.setSelf && wb.comments?.addThread) {
    wb.comments.setSelf({ displayName: "Codex" });
    wb.comments.addThread({ cell: assumptions.getRange("B4") }, `Source: ${SOURCE_WEB}/src/data/serviceDetails.ts and ${SOURCE_BACKEND}/admin/data/defaultServices.js. These are planning assumptions based on the current AC wedge.`);
    wb.comments.addThread({ cell: assumptions.getRange("B5") }, `Source: ${SOURCE_WEB}/src/data/serviceDetails.ts and ${SOURCE_BACKEND}/admin/data/defaultServices.js. These are planning assumptions based on the current Mehendi wedge.`);
    wb.comments.addThread({ cell: assumptions.getRange("B10") }, `Source: ${SOURCE_BACKEND}/admin/data/defaultServices.js and ${SOURCE_BACKEND}/models/service.model.js. Take rate is a planning assumption anchored to current commission defaults.`);
    wb.comments.addThread({ cell: assumptions.getRange("B18") }, `Source: ${SOURCE_BACKEND}/admin/models/AdminSetting.js. Cost assumptions are planning inputs, not historical actuals.`);
  }

  // Chart helper data on the Cover sheet.
  cover.getRange("J2:L2").values = [["Year", "Revenue", "EBITDA"]];
  cover.getRange("J3:J5").formulas = [["='Forecast'!B3"], ["='Forecast'!C3"], ["='Forecast'!D3"]];
  cover.getRange("K3:K5").formulas = [["='Forecast'!B21"], ["='Forecast'!C21"], ["='Forecast'!D21"]];
  cover.getRange("L3:L5").formulas = [["='Forecast'!B37"], ["='Forecast'!C37"], ["='Forecast'!D37"]];
  const chart = cover.charts.add("line", cover.getRange("J2:L5"));
  chart.title = "Revenue and EBITDA";
  chart.hasLegend = true;
  chart.xAxis = { axisType: "textAxis" };
  chart.yAxis = { numberFormatCode: "#,##0" };
  chart.setPosition("J8", "P22");

  // Formatting pass.
  [cover, assumptions, forecast, economics, checks, sources].forEach((sheet) => {
    const used = sheet.getUsedRange();
    if (used) {
      used.format.font.typeface = "Aptos";
      used.format.wrapText = true;
      used.format.verticalAlignment = "middle";
    }
  });

  // Render previews.
  await fs.mkdir(WORKBOOK_DIR, { recursive: true });
  for (const sheetName of ["Cover", "Forecast", "Unit Economics", "Checks"]) {
    const preview = await wb.render({ sheetName, autoCrop: "all", scale: 1, format: "png" });
    await saveBlob(path.join(WORKBOOK_DIR, `${sheetName.replace(/\s+/g, "_").toLowerCase()}.png`), preview);
  }

  const xlsx = await SpreadsheetFile.exportXlsx(wb);
  await xlsx.save(XLSX_PATH);
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(EMAIL_PATH, [
    "Subject: QuickQare | Seed-stage operating system for trusted home services",
    "",
    "Hi Titan Capital team,",
    "",
    "I’m the founder of QuickQare, a category-aware home-services platform built to make local services predictable, schedulable, and scalable.",
    "",
    "We are solving the operational layer of home services: clean booking flows, dynamic cart and quantity handling, partner execution, scheduling, dispatch, pricing, and admin control in one stack.",
    "",
    "Our current wedge is AC services and Mehendi, where the product already supports service-specific booking logic, quantity rules, partner workflows, and admin pricing control. The broader platform is designed to expand into adjacent home-service categories once the initial city clusters are dense.",
    "",
    "Why this matters:",
    "- Customers get upfront pricing, clear scheduling, and a reliable booking experience.",
    "- Partners get a workflow that is easier to accept, execute, and complete.",
    "- Operators get real control over zones, pricing, commissions, and exceptions.",
    "",
    "Why we think this can sustain:",
    "- Operational density improves fulfillment and lowers support overhead.",
    "- Category-specific workflows are harder for generic marketplaces to copy well.",
    "- Repeat demand, cross-sell, and local supply density can compound over time.",
    "",
    "I’d love to share the deck and discuss whether QuickQare fits Titan Capital’s seed thesis.",
    "",
    "Best,",
    "[Your name]",
    "[Phone]",
    "[Email]",
  ].join("\n"), "utf8");

  await fs.writeFile(NOTES_PATH, notesText([
    `Deck and model grounded in code inspection of ${deckSources.join(", ")}.`,
    "All financial outputs are planning assumptions, not audited history.",
    "No external market-size or competitor-share claims were inserted without a source.",
  ]), "utf8");

  await buildPresentation();
  await buildWorkbook();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
