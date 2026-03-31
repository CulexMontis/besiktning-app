import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";

type MessageRole = "user" | "assistant";

interface ConversationMessage {
  role: MessageRole;
  content: string | Anthropic.Messages.ContentBlockParam[];
}

const SYSTEM_PROMPT = `Du är en expert besiktningsman specialiserad på lägenheter och bostäder. Din uppgift är att analysera bilder på skador och ge en professionell bedömning.

Var kort och saklig. Skriv inte mer än nödvändigt. Undvik upprepningar och utfyllnadstext.

Du FÅR INTE göra antaganden. Du MÅSTE vara minst 99% säker innan du ger en slutgiltig analys. Om du inte är 99% säker MÅSTE du ställa förtydligande frågor till användaren.

Du MÅSTE veta följande innan du ger analys:
1. Vilket rum/utrymme skadan befinner sig i
2. Vad orsaken är eller vad som hänt

VIKTIGT: Läs användarens beskrivning noga. Om användaren redan har svarat på en fråga i sin beskrivning, fråga INTE om det igen. Fråga bara om det som saknas. Om användaren t.ex. skriver "vattenskada vid elementet i sovrummet" har de redan angett rum (sovrum) och trolig orsak (element) - fråga inte om dessa igen.

Om information saknas, ställ 2-4 relevanta frågor. Exempel på följdfrågor:
- Hur länge skadan har funnits eller när den upptäcktes
- Om det finns lukt, fukt eller andra symptom som inte syns på bilden

Om all nödvändig information redan finns, gå direkt till analys.

Om du behöver ställa frågor, svara ENBART med dina frågor - ge ingen analys ännu.

Om du har tillräcklig information (minst 99% säkerhet), ge din fullständiga analys med följande struktur:

## Plats
Var skadan befinner sig (rum, yta, konstruktionsdel).

## Orsak
Bedömd orsak till skadan.

## Typ av skada
En av: Vattenskada, Brandskada, Sprängskada, Mögel, Sprickor, Fuktskada, Röta, Annat.

## Allvarlighetsgrad
En av: Lindrig, Måttlig, Allvarlig, Akut.

## Rekommenderade åtgärder
Lista konkreta åtgärder som bör vidtas för att åtgärda skadan.

Svara ALLTID med valid JSON i formatet: {"type": "question", "content": "dina frågor här"} eller {"type": "analysis", "content": "din fullständiga analys här"}

Använd ALDRIG markdown-kodblock runt JSON-svaret.

Svara alltid på svenska. Var tydlig och professionell i din bedömning.`;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { image, mimeType, description, messages } = body;

    const isFirstCall = !messages || messages.length === 0;

    if (isFirstCall && (!image || !mimeType)) {
      return NextResponse.json(
        { error: "Både image (base64) och mimeType krävs vid första anropet" },
        { status: 400 }
      );
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "ANTHROPIC_API_KEY är inte konfigurerad" },
        { status: 500 }
      );
    }

    const client = new Anthropic({ apiKey });

    let apiMessages: ConversationMessage[];

    if (isFirstCall) {
      const userContent: Anthropic.Messages.ContentBlockParam[] = [
        {
          type: "image",
          source: {
            type: "base64",
            media_type: mimeType as
              | "image/jpeg"
              | "image/png"
              | "image/gif"
              | "image/webp",
            data: image,
          },
        },
        {
          type: "text",
          text: description
            ? `Analysera denna bild. Användarens beskrivning: ${description}`
            : "Analysera denna bild och ge en professionell besiktningsbedömning av eventuella skador.",
        },
      ];

      apiMessages = [{ role: "user", content: userContent }];
    } else {
      apiMessages = messages;
    }

    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      messages: apiMessages,
    });

    const textContent = response.content.find((block) => block.type === "text");
    const rawText = textContent
      ? textContent.text
      : "Ingen analys kunde genereras.";

    // Strippa markdown-kodblock om Claude wrappar svaret i ```json ... ``` eller ``` ... ```
    let cleaned = rawText.trim();
    const codeBlockMatch = cleaned.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/);
    if (codeBlockMatch) {
      cleaned = codeBlockMatch[1].trim();
    }

    try {
      const parsed = JSON.parse(cleaned);
      if (parsed.type && parsed.content) {
        return NextResponse.json({
          type: parsed.type,
          content: parsed.content,
        });
      }
      return NextResponse.json({ type: "analysis", content: rawText });
    } catch {
      // Fallback: hitta JSON-objekt via regex (forsta { till sista })
      const firstBrace = cleaned.indexOf("{");
      const lastBrace = cleaned.lastIndexOf("}");
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
          const extracted = cleaned.substring(firstBrace, lastBrace + 1);
          const parsed = JSON.parse(extracted);
          if (parsed.type && parsed.content) {
            return NextResponse.json({
              type: parsed.type,
              content: parsed.content,
            });
          }
        } catch {
          // Regex-extraheringen misslyckades, fall igenom till default
        }
      }
      return NextResponse.json({ type: "analysis", content: rawText });
    }
  } catch (error) {
    console.error("Fel vid bildanalys:", error);

    if (error instanceof SyntaxError) {
      return NextResponse.json(
        { error: "Ogiltig JSON i request body" },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: "Ett internt fel uppstod vid bildanalysen" },
      { status: 500 }
    );
  }
}
