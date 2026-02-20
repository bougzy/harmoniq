import { NextRequest, NextResponse } from 'next/server';
import { getCollection } from '@/lib/mongodb/client';

export async function GET() {
  try {
    const collection = await getCollection('beats');
    const beats = await collection.find({}).sort({ createdAt: -1 }).toArray();
    return NextResponse.json({ ok: true, beats });
  } catch (error) {
    console.error('Failed to load beats:', error);
    return NextResponse.json({ error: 'Failed to load beats' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const collection = await getCollection('beats');

    const beat = {
      ...body,
      createdAt: body.createdAt || Date.now(),
      updatedAt: Date.now(),
    };

    if (body._id) {
      // eslint-disable-next-line
      await collection.updateOne({ _id: body._id } as any, { $set: beat }, { upsert: true });
    } else {
      beat._id = `beat-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      // eslint-disable-next-line
      await collection.insertOne(beat as any);
    }

    return NextResponse.json({ ok: true, beat });
  } catch (error) {
    console.error('Failed to save beat:', error);
    return NextResponse.json({ error: 'Failed to save beat' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

    const collection = await getCollection('beats');
    // eslint-disable-next-line
    await collection.deleteOne({ _id: id } as any);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete beat:', error);
    return NextResponse.json({ error: 'Failed to delete beat' }, { status: 500 });
  }
}
