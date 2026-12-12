import styles from "./inicio-screen.module.css";

// La misma escena acompaña el cambio de tema, incluso sin conexión.
export function CasitaLandscape() {
  return (
    <svg className={styles.landscape} aria-hidden="true" viewBox="0 0 380 160" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="casita-sky" x2="0" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset=".58" stopColor="var(--horizon)" />
        </linearGradient>
        <linearGradient id="casita-shade">
          <stop stopColor="var(--forest)" />
          <stop offset=".28" stopColor="var(--forest)" stopOpacity=".97" />
          <stop offset=".49" stopColor="var(--forest)" stopOpacity=".76" />
          <stop offset=".69" stopColor="var(--forest)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="casita-roof" x2="0" y2="1">
          <stop stopColor="var(--tile)" />
          <stop offset="1" stopColor="var(--eaves)" />
        </linearGradient>
        <g id="casita-palm">
          <path d="M-2 2Q11 33 4 90H12Q15 40 1-1Z" />
          <path d="M0 0C-16-11-39-5-48 14Q-40 8-34 8L-30 3L-32 8L-23 5L-20 1L-21 5Q-14 2 0 2
            M0 1Q-25 0-29 35L-22 23L-21 18L-20 21L-14 14L-14 9L-12 13Z
            M1 2Q3-30-39-23L-28-20L-23-21L-26-19L-13-14L-10-15L-12-13Z
            M-1 0Q9-31 38-18L24-15L18-17L21-14L9-9L8-12L7-7Z
            M0 0Q30-14 45 17L32 10L27 5L29 9L21 7L17 2L18 6Z
            M0 0Q25 3 28 32L22 24L19 15L19 21L13 15L11 10L10 13Z
            M-1 0Q-13 6-5 30L-3 22L-4 16L-2 19L1 1Z" />
        </g>
        <path id="casita-leaves" d="M0 0Q-4-18-22-21Q-17-9-3-2Q-16-11-29-6Q-21 2 0 0Q-7-22 1-33Q10-20 2-2Q10-25 23-22Q20-11 4-2Q14-9 29-7Q17 2 0 0" />
      </defs>

      <path fill="url(#casita-sky)" d="M0 0H380V160H0Z" />
      <g fill="var(--sun)">
        <circle cx="267" cy="43" r="38" opacity=".12" />
        <circle cx="267" cy="43" r="27" opacity=".23" />
        <circle cx="267" cy="43" r="19" />
        <path className={styles.stars} d="m222 28 1-4 1 4 4 1-4 1-1 4-1-4-4-1zM298 13h2v2h-2zm-49 5h1v1h-1zm38 33h2v2h-2zm-85-40h2v2h-2zm116 23h2v2h-2z" />
      </g>
      <path fill="#fff7d9" opacity=".45" d="M167 45q8-5 19-4 5-7 16-4 6-1 12 4l20 4ZM235 58l12-2q12-6 19-2l22 4Zm53-18q8-5 15-4 4-4 14-3l13 6Z" />
      <path fill="none" stroke="var(--distant)" strokeLinecap="round" strokeWidth="1.45" d="M224 22q5 0 7 4 1-5 6-6m-26 12q3-1 6 2 1-4 4-5m64-2q3-1 5 2 1-3 4-4" />
      <path fill="var(--distant)" opacity=".45" d="M0 51Q69 14 134 39T218 59Q233 54 262 75Q285 66 300 58T340 48L380 32V107H0Z" />
      <path fill="var(--distant)" d="M0 73Q98 37 164 57L196 61Q220 64 231 74T268 85Q281 82 294 76Q320 58 341 60L380 49V110H0Z" />
      <path fill="var(--water)" d="M139 86H333V130H139Z" />
      <path fill="var(--sun)" opacity=".6" d="m232 90 28-1 17 1-27 1Zm8 5 29-1-5 2h-27Zm-16 5 22-2 14 2Zm8 6 21-3-6 3Z" />
      <path fill="var(--hills)" d="M0 45Q133 11 190 71Q203 82 221 83L246 89L191 94L229 100L159 121H0ZM380 56Q338 55 317 77L282 86L380 96Z" />
      <path fill="var(--grove)" d="M0 97Q47 42 96 61T161 83Q194 91 223 114L290 100Q340 69 380 76V160H0Z" />
      <use href="#casita-palm" fill="var(--hills)" transform="translate(236 76) scale(-.48 .54)" />
      <use href="#casita-palm" fill="var(--grove)" transform="translate(352 31) scale(-1.06 1.04)" />
      <use href="#casita-palm" fill="var(--hills)" transform="translate(373 59) scale(.65)" />
      <path fill="var(--lawn)" d="M169 139Q252 106 380 119V160H139Z" />
      <path fill="var(--wall)" opacity=".7" d="M286 124Q276 134 303 138Q338 143 312 160H271Q323 146 287 140Q261 135 282 124Z" />

      {/* Terraza, aleros y cubierta de teja. */}
      <path fill="var(--wall)" d="M252 91H339V122H252Z" />
      <path fill="var(--side)" d="M253 94H340V102L307 107L280 99L252 104ZM304 96H339V121H304Z" />
      <path fill="var(--window)" d="M258 102H269V116H258ZM278 100H291V120H278ZM310 102H318V115H310ZM324 102H332V115H324Z" />
      <path stroke="var(--wall)" strokeWidth="1.3" d="M263 102V116M284 100V120M314 102V116M328 102V116" />
      <path fill="var(--eaves)" d="M244 96L271 71H327L350 96L344 100H245Z" />
      <path fill="url(#casita-roof)" d="M243 96L270 71H327L350 96Z" />
      <path fill="var(--tile)" d="M243 96L270 71L295 96Z" />
      <path fill="none" stroke="var(--wall)" strokeWidth="1.1" opacity=".55" d="M244 96L270 71H327M269 71L294 96M281 73L303 95M292 73L312 95M302 73L321 95M311 73L330 95M320 73L339 95" />
      <path fill="var(--wall)" d="M246 98L270 79L294 98ZM248 98H251V121H248ZM290 98H293V121H290ZM305 98H308V121H305ZM337 98H340V121H337Z" />
      <path fill="var(--eaves)" d="M240 97L270 73L301 98H295L270 79L245 98Z" />
      <path fill="var(--grove)" d="M265 90H275V94H265ZM244 120H344V124H244Z" />
      <path stroke="var(--wall)" strokeWidth="1.6" d="M245 120H344M249 111H273M294 111H342M300 111V120M314 111V120M322 111V120M330 111V120M255 111V120M263 111V120M270 111V120M275 124H293M272 127H296" />

      <g fill="var(--hills)">
        <use href="#casita-leaves" transform="translate(253 126) scale(.58)" />
        <use href="#casita-leaves" transform="translate(317 127) scale(.44)" />
        <use href="#casita-leaves" transform="translate(350 126) rotate(-18) scale(.8)" />
      </g>
      <path fill="var(--grove)" d="M0 119Q124 75 201 113Q232 112 267 138L245 160H0ZM380 102Q356 111 349 131Q323 123 307 130Q338 140 322 160H380Z" />
      <use href="#casita-palm" fill="var(--forest)" transform="translate(209 70) scale(.69 .79)" />
      <path fill="var(--forest)" d="M0 83Q100 66 189 118Q208 143 244 138Q274 140 298 160H0ZM380 115Q334 128 311 160H380Z" />
      <g fill="var(--grove)">
        <use href="#casita-leaves" transform="translate(193 163) rotate(-24) scale(1.4)" />
        <use href="#casita-leaves" transform="translate(351 159) rotate(17) scale(.98)" />
      </g>
      <g fill="var(--leaf)">
        <use href="#casita-leaves" transform="translate(240 163) rotate(18) scale(.92)" />
        <use href="#casita-leaves" transform="translate(371 162) rotate(-15) scale(1.35)" />
      </g>
      <path fill="url(#casita-shade)" d="M0 0H380V160H0Z" />
    </svg>
  );
}
