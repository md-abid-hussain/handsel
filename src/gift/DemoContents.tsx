import { Unpacked } from "../parcel/ParcelStage";

/**
 * Stand-in contents for a live room until real gifts exist: a letter, a strip
 * of promise coupons and a ticket. Static for now.
 */
export function DemoContents() {
  return (
    <>
      <Unpacked tilt={-1.2}>
        <article className="sheet px-6 py-7">
          <p className="font-hand text-[1.7rem] leading-[1.15]">
            You opened it.
            <br />
            Everyone who sent this was right here with you while you did.
          </p>
          <p className="mt-4 font-hand text-2xl opacity-70">with love, all of us</p>
        </article>
      </Unpacked>

      <Unpacked tilt={1.4}>
        <article className="sheet overflow-hidden">
          <h2 className="bg-cranberry px-5 py-2.5 font-display text-lg text-cream">Three promises</h2>
          <ul className="divide-y divide-dashed divide-ink/25">
            {["One breakfast in bed", "A whole afternoon, phones away", "The last slice, no questions asked"].map(
              (promise) => (
                <li key={promise} className="px-5 py-3 font-hand text-2xl leading-tight">
                  {promise}
                </li>
              ),
            )}
          </ul>
        </article>
      </Unpacked>

      <Unpacked tilt={-0.8}>
        <article className="sheet flex items-stretch overflow-hidden">
          <div className="flex-1 px-5 py-4">
            <h2 className="font-display text-lg">Admit one</h2>
            <p className="text-sm opacity-75">A ticket or gift code sits here, under foil you scratch away.</p>
          </div>
          <div className="grid w-24 place-items-center border-l-2 border-dashed border-ink/25 bg-marigold font-display text-2xl">
            No. 1
          </div>
        </article>
      </Unpacked>
    </>
  );
}
