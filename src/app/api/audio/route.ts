import { NextRequest, NextResponse } from 'next/server';
import { getCollection } from '@/lib/mongodb/client';

// GET /api/audio?id=xxx - Download audio data for a recording
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

    const collection = await getCollection('recordings');
    // eslint-disable-next-line
    const recording = await collection.findOne({ _id: id as any });

    if (!recording) {
      return NextResponse.json({ error: 'Recording not found' }, { status: 404 });
    }

    if (!recording.audioData) {
      return NextResponse.json({ error: 'No audio data' }, { status: 404 });
    }

    const buffer = Buffer.from(recording.audioData as string, 'base64');
    return new NextResponse(buffer, {
      headers: {
        'Content-Type': (recording.type as string) || 'audio/webm',
        'Content-Length': buffer.length.toString(),
        'Content-Disposition': `attachment; filename="${recording.name || 'recording'}.webm"`,
      },
    });
  } catch (error) {
    console.error('Failed to get audio:', error);
    return NextResponse.json({ error: 'Failed to get audio' }, { status: 500 });
  }
}

// POST /api/audio - Upload and store an audio file
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const audioFile = formData.get('audio') as File | null;
    const name = formData.get('name') as string || 'Uploaded Audio';
    const source = formData.get('source') as string || 'upload';

    if (!audioFile) {
      return NextResponse.json({ error: 'No audio file' }, { status: 400 });
    }

    if (audioFile.size > 50 * 1024 * 1024) {
      return NextResponse.json({ error: 'File too large (50MB max)' }, { status: 413 });
    }

    const arrayBuffer = await audioFile.arrayBuffer();
    const base64Audio = Buffer.from(arrayBuffer).toString('base64');

    const collection = await getCollection('recordings');
    const doc = {
      _id: `audio-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      name,
      source,
      size: audioFile.size,
      type: audioFile.type,
      audioData: base64Audio,
      createdAt: Date.now(),
    };

    // eslint-disable-next-line
    await collection.insertOne(doc as any);

    return NextResponse.json({ ok: true, audio: { _id: doc._id, name, source, size: audioFile.size, type: audioFile.type, createdAt: doc.createdAt } });
  } catch (error) {
    console.error('Failed to store audio:', error);
    return NextResponse.json({ error: 'Failed to store audio' }, { status: 500 });
  }
}
