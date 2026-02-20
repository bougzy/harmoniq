import { NextRequest, NextResponse } from 'next/server';
import { getCollection } from '@/lib/mongodb/client';

export async function GET() {
  try {
    const collection = await getCollection('recordings');
    const recordings = await collection
      .find({})
      .sort({ createdAt: -1 })
      .project({ audioData: 0 }) // Exclude large audio data from listing
      .toArray();
    return NextResponse.json({ ok: true, recordings });
  } catch (error) {
    console.error('Failed to load recordings:', error);
    return NextResponse.json({ error: 'Failed to load recordings' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const name = formData.get('name') as string || `Recording ${new Date().toLocaleString()}`;
    const audioFile = formData.get('audio') as File | null;
    const source = formData.get('source') as string || 'upload'; // 'mic', 'upload', 'drums', 'stems'
    const duration = parseFloat(formData.get('duration') as string || '0');

    if (!audioFile) {
      return NextResponse.json({ error: 'No audio file provided' }, { status: 400 });
    }

    const arrayBuffer = await audioFile.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const base64Audio = buffer.toString('base64');

    const collection = await getCollection('recordings');
    const recording = {
      _id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      name,
      source,
      duration,
      size: audioFile.size,
      type: audioFile.type,
      audioData: base64Audio,
      createdAt: Date.now(),
    };

    // eslint-disable-next-line
    await collection.insertOne(recording as any);

    // Return without audioData to save bandwidth
    const { audioData: _, ...meta } = recording;
    return NextResponse.json({ ok: true, recording: meta });
  } catch (error) {
    console.error('Failed to save recording:', error);
    return NextResponse.json({ error: 'Failed to save recording' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

    const collection = await getCollection('recordings');
    // eslint-disable-next-line
    await collection.deleteOne({ _id: id } as any);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete recording:', error);
    return NextResponse.json({ error: 'Failed to delete recording' }, { status: 500 });
  }
}
