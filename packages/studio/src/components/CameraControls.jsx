import { useState, useRef, useEffect } from "react";
import { CAMERA_MAP, LENS_MAP, FOCAL_PERSPECTIVE, APERTURE_EFFECT } from "../lib/promptUtils.js";

const ASSET_URLS = {
    // CAMERA
    "Modular 8K Digital": "/assets/cinema/modular_8k_digital.webp",
    "Full-Frame Cine Digital": "/assets/cinema/full_frame_cine_digital.webp",
    "Grand Format 70mm Film": "/assets/cinema/grand_format_70mm_film.webp",
    "Studio Digital S35": "/assets/cinema/studio_digital_s35.webp",
    "Classic 16mm Film": "/assets/cinema/classic_16mm_film.webp",
    "Premium Large Format Digital": "/assets/cinema/premium_large_format_digital.webp",

    // LENS
    "Creative Tilt Lens": "/assets/cinema/creative_tilt_lens.webp",
    "Compact Anamorphic": "/assets/cinema/compact_anamorphic.webp",
    "Extreme Macro": "/assets/cinema/extreme_macro.webp",
    "70s Cinema Prime": "/assets/cinema/70s_cinema_prime.webp",
    "Classic Anamorphic": "/assets/cinema/classic_anamorphic.webp",
    "Premium Modern Prime": "/assets/cinema/premium_modern_prime.webp",
    "Warm Cinema Prime": "/assets/cinema/warm_cinema_prime.webp",
    "Swirl Bokeh Portrait": "/assets/cinema/swirl_bokeh_portrait.webp",
    "Vintage Prime": "/assets/cinema/vintage_prime.webp",
    "Halation Diffusion": "/assets/cinema/halation_diffusion.webp",
    "Clinical Sharp Prime": "/assets/cinema/clinical_sharp_prime.webp",

    // APERTURE
    "f/1.4": "/assets/cinema/f_1_4.webp",
    "f/4": "/assets/cinema/f_4.webp",
    "f/11": "/assets/cinema/f_11.webp"
};

function CameraColumn({ title, items, keyName, value, onChange }) {
    const listRef = useRef(null);

    // Scroll-based selection logic
    const handleScroll = () => {
        if (!listRef.current) return;
        const list = listRef.current;
        const centerY = list.scrollTop + (list.clientHeight / 2);
        let closest = null;
        let minDist = Infinity;

        // Skip spacer elements by filtering items with dataset.value
        const children = Array.from(list.children).filter(c => c.dataset.value);

        children.forEach(child => {
            const childCenter = child.offsetTop + (child.offsetHeight / 2);
            const dist = Math.abs(centerY - childCenter);
            if (dist < minDist) {
                minDist = dist;
                closest = child;
            }
        });

        if (closest && closest.dataset.value !== value) {
            onChange(keyName, closest.dataset.value);
        }
    };

    useEffect(() => {
        const list = listRef.current;
        if (!list) return;
        const initialItem = Array.from(list.children).find(c => c.dataset.value == value);
        if (initialItem) {
            // setTimeout to let layout calculate
            setTimeout(() => {
                initialItem.scrollIntoView({ block: 'center' });
            }, 100);
        }
    }, []); // Only orient on mount

    return (
        <div className="flex flex-col items-center relative w-[130px] shrink-0 snap-center group">
            <div className="mb-2 text-[9px] font-black text-white/40 uppercase tracking-[0.2em] text-center">
                {title}
            </div>
            
            <div className="relative overflow-hidden w-full h-[280px] bg-[#1a1a1a]/80 rounded-[2rem] border border-white/5 shadow-2xl backdrop-blur-xl transition-transform duration-300">
                <div className="absolute top-0 left-0 right-0 h-20 bg-gradient-to-b from-[#1a1a1a] via-[#1a1a1a]/80 to-transparent z-20 pointer-events-none rounded-t-[2rem]"></div>
                
                <div 
                    ref={listRef}
                    onScroll={handleScroll}
                    className="h-full overflow-y-auto no-scrollbar snap-y snap-mandatory relative z-10"
                >
                    <div style={{ height: 'calc(50% - 50px)' }}></div>
                    
                    {items.map(item => {
                        const isSelected = item == value; // Intentionally == for focal length int vs string
                        const imageUrl = ASSET_URLS[item];

                        return (
                            <div 
                                key={item}
                                data-value={item}
                                onClick={(e) => {
                                    e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                }}
                                className={`
                                    h-[100px] flex flex-col items-center justify-center gap-2
                                    snap-center cursor-pointer transition-all duration-300 ease-out
                                    text-white p-2 select-none 
                                    ${isSelected ? "opacity-100 scale-100 blur-0 z-30" : "opacity-30 scale-75 blur-[1px]"}
                                `}
                            >
                                <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-all duration-300 overflow-hidden relative
                                    ${isSelected ? "border border-[#d9ff00]/50 shadow-[0_0_15px_rgba(217,255,0,0.2)] bg-[#d9ff00]/10 scale-110" : "border border-white/10 bg-white/5"}`}
                                >
                                    {imageUrl ? (
                                        <img src={imageUrl} alt={String(item)} className="w-full h-full object-cover opacity-80" />
                                    ) : keyName === 'focal' ? (
                                        <span className={`text-sm font-bold ${isSelected ? "text-[#d9ff00]" : "text-white/50"}`}>{item}</span>
                                    ) : (
                                        <div className="w-3 h-3 bg-white/20 rounded-full"></div>
                                    )}
                                </div>
                                <span className={`text-[9px] font-bold uppercase text-center leading-tight max-w-full truncate px-1 tracking-wider ${isSelected ? "text-[#d9ff00]" : ""}`}>
                                    {item}
                                </span>
                            </div>
                        );
                    })}
                    
                    <div style={{ height: 'calc(50% - 50px)' }}></div>
                </div>

                <div className="absolute bottom-0 left-0 right-0 h-20 bg-gradient-to-t from-[#1a1a1a] via-[#1a1a1a]/80 to-transparent z-20 pointer-events-none rounded-b-[2rem]"></div>
            </div>
        </div>
    );
}

export default function CameraControls({ state, onChange }) {
    const numFocals = Object.keys(FOCAL_PERSPECTIVE).map(k => parseInt(k));

    return (
        <div className="w-full h-full flex justify-start gap-4 py-4 px-4 overflow-x-auto no-scrollbar snap-x">
            <CameraColumn title="Camera" items={Object.keys(CAMERA_MAP)} keyName="camera" value={state.camera} onChange={onChange} />
            <CameraColumn title="Lens" items={Object.keys(LENS_MAP)} keyName="lens" value={state.lens} onChange={onChange} />
            <CameraColumn title="Focal Length" items={numFocals} keyName="focal" value={state.focal} onChange={onChange} />
            <CameraColumn title="Aperture" items={Object.keys(APERTURE_EFFECT)} keyName="aperture" value={state.aperture} onChange={onChange} />
        </div>
    );
}
