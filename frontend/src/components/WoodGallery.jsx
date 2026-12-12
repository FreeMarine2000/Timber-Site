import Image from 'next/image';
import { WOOD_PHOTOS } from '@/lib/textures';

export default function WoodGallery() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
      {WOOD_PHOTOS.map((src, index) => (
        <div key={src} className="relative h-64 w-full overflow-hidden rounded-lg">
          <Image
            src={src}
            alt={`Wood slab ${index + 1}`}
            fill
            sizes="(max-width: 768px) 100vw, 50vw"
            className="object-cover hover:scale-105 transition-transform duration-300"
          />
        </div>
      ))}
    </div>
  );
}
