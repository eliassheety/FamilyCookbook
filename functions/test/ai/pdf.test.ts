import { describe, it, expect } from 'vitest';
import { extractRecipe, isPdfBuffer, MAX_PDFS } from '../../src/ai';
import { buildExtractUserText } from '../../src/ai/prompts';
import { deleteDraftAudio } from '../../src/drafts';
import { fakeClient, toolResponse } from './fakeClient';

const SAMPLE_PDF = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n', 'ascii');
const SAMPLE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);

const sampleRecipe = {
  isRecipe: true,
  originalLanguage: 'de',
  text: {
    original: {
      title: 'Omas Marillenkuchen',
      ingredients: [{ amount: 250, unit: 'g', name: 'Mehl' }],
      steps: ['Alles verrühren und bei 180 °C backen.'],
    },
    de: {
      title: 'Omas Marillenkuchen',
      ingredients: [{ amount: 250, unit: 'g', name: 'Mehl' }],
      steps: ['Alles verrühren und bei 180 °C backen.'],
    },
    en: {
      title: "Oma's Apricot Cake",
      ingredients: [{ amount: 250, unit: 'g', name: 'flour' }],
      steps: ['Mix everything and bake at 180 °C.'],
    },
    ar: {
      title: 'كيك المشمش تبع التيتا',
      ingredients: [{ amount: 250, unit: 'g', name: 'طحين' }],
      steps: ['منخلط كل شي ومنخبز على ١٨٠ درجة.'],
    },
  },
  servings: 8,
  prepMinutes: 15,
  cookMinutes: 40,
  totalMinutes: 55,
  labels: ['sweets'],
  proposedLabels: [],
  source: { name: 'Backbuch.pdf' },
  flags: [],
  warnings: [],
};

describe('isPdfBuffer', () => {
  it('detects standard PDF headers and rejects non-PDF buffers', () => {
    expect(isPdfBuffer(SAMPLE_PDF)).toBe(true);
    expect(isPdfBuffer(Buffer.concat([Buffer.from('   \n'), SAMPLE_PDF]))).toBe(true);
    expect(isPdfBuffer(SAMPLE_JPEG)).toBe(false);
    expect(isPdfBuffer(Buffer.from('not a pdf'))).toBe(false);
    expect(isPdfBuffer(Buffer.alloc(0))).toBe(false);
  });
});

describe('extractRecipe with PDFs', () => {
  it('sends PDFs as Anthropic document blocks and includes <pdfs> prompt context', async () => {
    const client = fakeClient([toolResponse('save_recipe', sampleRecipe)]);
    const res = await extractRecipe(
      { pdfPaths: ['uploads/u1/d1/pdf-0.pdf'], note: 'only page 2' },
      {
        client,
        labels: [{ id: 'sweets', category: 'type', names: { de: 'Süßes', en: 'Sweets', ar: 'حلويات' } }],
        dialect: 'lebanese',
        loadImage: async () => ({ data: SAMPLE_JPEG, mediaType: 'image/jpeg' }),
        loadPdf: async () => ({ data: SAMPLE_PDF, mediaType: 'application/pdf' }),
      },
    );

    expect(res.isRecipe).toBe(true);
    expect(res.text.original.title).toBe('Omas Marillenkuchen');
    expect(res.source.type).toBe('text');
    expect(client.calls).toHaveLength(1);
    const content = (client.calls[0].messages as { content: Record<string, unknown>[] }[])[0].content;
    expect(content[0]).toEqual({
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: SAMPLE_PDF.toString('base64') },
    });
    const textPart = content[content.length - 1] as { text: string };
    expect(textPart.text).toContain('<pdfs>1 PDF document(s) attached above.');
    expect(textPart.text).toContain('<user_note>only page 2</user_note>');
  });

  it('supports PDF + photo combined and enforces MAX_PDFS cap with warning', async () => {
    const client = fakeClient([toolResponse('save_recipe', sampleRecipe)]);
    const paths = ['0', '1', '2', '3'].map((n) => `uploads/u1/d1/pdf-${n}.pdf`);
    const res = await extractRecipe(
      { pdfPaths: paths, imagePaths: ['uploads/u1/d1/0.jpg'] },
      {
        client,
        labels: [],
        dialect: 'lebanese',
        loadImage: async () => ({ data: SAMPLE_JPEG, mediaType: 'image/jpeg' }),
        loadPdf: async () => ({ data: SAMPLE_PDF, mediaType: 'application/pdf' }),
      },
    );

    expect(res.warnings.some((w) => w.includes(`first ${MAX_PDFS} PDF`))).toBe(true);
    const content = (client.calls[0].messages as { content: Record<string, unknown>[] }[])[0].content;
    expect(content.filter((b) => b.type === 'document')).toHaveLength(MAX_PDFS);
    expect(content.filter((b) => b.type === 'image')).toHaveLength(1);
    expect(res.source.type).toBe('photo');
  });

  it('throws a clear error when every uploaded PDF is invalid', async () => {
    const client = fakeClient([]);
    await expect(
      extractRecipe(
        { pdfPaths: ['uploads/u1/d1/pdf-0.pdf'] },
        {
          client,
          labels: [],
          dialect: 'lebanese',
          loadImage: async () => ({ data: SAMPLE_JPEG, mediaType: 'image/jpeg' }),
          loadPdf: async () => ({ data: Buffer.from('not a real pdf'), mediaType: 'application/pdf' }),
        },
      ),
    ).rejects.toThrow(/None of the PDF files could be read/);
    expect(client.calls).toHaveLength(0);
  });

  it('translates password-protected and >100-page PDF API errors into friendly messages', async () => {
    const encryptedErr = Object.assign(new Error('400 PDF is password-protected'), { status: 400 });
    const client1 = fakeClient([encryptedErr]);
    await expect(
      extractRecipe(
        { pdfPaths: ['uploads/u1/d1/pdf-0.pdf'] },
        {
          client: client1,
          labels: [],
          dialect: 'lebanese',
          loadImage: async () => ({ data: SAMPLE_JPEG, mediaType: 'image/jpeg' }),
          loadPdf: async () => ({ data: SAMPLE_PDF, mediaType: 'application/pdf' }),
        },
      ),
    ).rejects.toThrow(/password-protected/);

    const pagesErr = Object.assign(new Error('400 maximum of 100 pages exceeded'), { status: 400 });
    const client2 = fakeClient([pagesErr]);
    await expect(
      extractRecipe(
        { pdfPaths: ['uploads/u1/d1/pdf-0.pdf'] },
        {
          client: client2,
          labels: [],
          dialect: 'lebanese',
          loadImage: async () => ({ data: SAMPLE_JPEG, mediaType: 'image/jpeg' }),
          loadPdf: async () => ({ data: SAMPLE_PDF, mediaType: 'application/pdf' }),
        },
      ),
    ).rejects.toThrow(/too many pages/);
  });

  it('adds a helpful warning when a PDF contains no recipe', async () => {
    const client = fakeClient([toolResponse('save_recipe', { ...sampleRecipe, isRecipe: false })]);
    const res = await extractRecipe(
      { pdfPaths: ['uploads/u1/d1/pdf-0.pdf'] },
      {
        client,
        labels: [],
        dialect: 'lebanese',
        loadImage: async () => ({ data: SAMPLE_JPEG, mediaType: 'image/jpeg' }),
        loadPdf: async () => ({ data: SAMPLE_PDF, mediaType: 'application/pdf' }),
      },
    );
    expect(res.isRecipe).toBe(false);
    expect(res.warnings).toContain('No recipe could be recognised in the PDF.');
  });

  it('cleans up owner PDF paths and rejects foreign paths', async () => {
    const deleted: string[] = [];
    const n = await deleteDraftAudio(
      'alice',
      ['uploads/alice/d1/pdf-0.pdf', 'uploads/bob/d1/pdf-0.pdf', 'recipes/r1/main.jpg'],
      async (p) => {
        deleted.push(p);
      },
    );
    expect(n).toBe(1);
    expect(deleted).toEqual(['uploads/alice/d1/pdf-0.pdf']);
    expect(buildExtractUserText({ pdfCount: 2 })).toContain('<pdfs>2 PDF document(s)');
  });
});
