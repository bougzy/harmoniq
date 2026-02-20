import { NextRequest, NextResponse } from 'next/server';
import { getCollection } from '@/lib/mongodb/client';

export async function GET() {
  try {
    const collection = await getCollection('projects');
    const projects = await collection.find({}).sort({ updatedAt: -1 }).toArray();
    return NextResponse.json({ ok: true, projects });
  } catch (error) {
    console.error('Failed to load projects:', error);
    return NextResponse.json({ error: 'Failed to load projects' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const collection = await getCollection('projects');

    const project = {
      ...body,
      updatedAt: Date.now(),
      createdAt: body.createdAt || Date.now(),
    };

    if (body._id) {
      // eslint-disable-next-line
      await collection.updateOne({ _id: body._id } as any, { $set: project }, { upsert: true });
    } else {
      project._id = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      // eslint-disable-next-line
      await collection.insertOne(project as any);
    }

    return NextResponse.json({ ok: true, project });
  } catch (error) {
    console.error('Failed to save project:', error);
    return NextResponse.json({ error: 'Failed to save project' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

    const collection = await getCollection('projects');
    // eslint-disable-next-line
    await collection.deleteOne({ _id: id } as any);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete project:', error);
    return NextResponse.json({ error: 'Failed to delete project' }, { status: 500 });
  }
}
