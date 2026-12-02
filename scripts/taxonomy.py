"""Build an explicit, editable genre crosswalk for a listening archive.

Pass a JSON list of original tags (or an object whose keys are tags).
Private artist names and listening records are never needed here.
"""
import argparse
import json
import re
import unicodedata
from pathlib import Path

VERSION = "1.3"
# More specific phrases take precedence. Earlier entries break ties.
# Word boundaries keep short names such as "rap" from matching "trap".
RULE_TEXT = """
Classical | Early music & Baroque | madrigal,viola da gamba,galante era
Classical | Opera & vocal | operetta,italian tenor,orthodox chant,oratory
Classical | Orchestral & chamber | austro-german modernism,violao classico,guitarra clasica
Country | Country | cowboy western,old west
Devotional | Gospel & worship | anglican liturgy,spirituals,adoracion,svensk lovsang,christian worship,christian uplift,christian a cappella,latin christian,nz christian,kirtan,christian relaxative
Electronic | Club & electronic | ethnotronica,deconstructed club,8-bit,discofox,electra,jamtronica,electropowerpop,new beat,belgian dance,bmore,covertrance,ambeat,power electronics,happy hardcore,schranz,brazilian bass,horror synth,balearic,futurepop,tekkno
Electronic | Bass & breakbeat | bmore,future garage,substep,deep liquid bass,speed garage,glitchcore,traprun
Electronic | Ambient & experimental | new age,nu age,environmental,binaural,hauntology,fluxwork,ethereal wave,new age piano
Folk & traditional | Brazilian regional styles | brega,umbanda,coco,musica tradicional brasileira
Folk & traditional | Brazilian popular music | musica popular amazonense,musica popular paraense,musica pernambucana,musica campista,musica maranhense
Folk & traditional | Folk & songwriters | chinese minyao,canzone d'autore,musica de intervencao,shanty,canzone napoletana,deathgrass,waiata maori,slack-key guitar,skiffle
Folk & traditional | African traditions | azontobeats,morna,musica cabo-verdiana
Folk & traditional | Caribbean & tropical | cha-cha-cha,kompa,twoubadou,bomba y plena,musica jibara,musica tradicional dominicana,porro,charanga
Folk & traditional | South American folk | polca paraguaya,folclor colombiano
Folk & traditional | Regional Mexican | tecnobanda,sierreno,banda,corridos cristianos
Folk & traditional | European traditions | sevdah,alpine yodeling,yodeling
Hip-hop | Hip-hop & rap | nerdcore,afroswing,hyphy
Latin urban | Reggaeton & dembow | cubaton,francoton
Pop | Alternative & indie pop | dreamo,austindie,elephant 6,ye ye,hopebeat,popgaze
Pop | Dance & synth-pop | scandipop,scandi pop,denpa-kei
Pop | Pop | tin pan alley,idol kayo,danseband,dansband,transpop,vocal harmony group,opm,nueva ola chilena,alte
Punk & metal | Punk & hardcore | mathcore,chicago hardcore,queercore,easycore,melodic hardcore,nintendocore
Punk & metal | Metal | neue deutsche harte,deathrash,epic doom,aggro chileno,trancecore
Reggae & ska | Reggae & ska | jawaiian
Rock | Alternative & indie rock | slowcore,mod revival,hamburger schule,garage psych,freakbeat,dreamgaze,hard alternative,paisley underground
Rock | Rock | surf music,instrumental surf,visual kei,oshare kei
Soul, R&B & funk | Funk & grooves | minneapolis sound,purple sound
Soundtrack & stage | Screen & game scores | vgm,lo-fi vgm,vgm remix,vgm instrumental,spytrack,final fantasy
Soundtrack & stage | Theatre & musicals | vaudeville,dark cabaret
Spoken & novelty | Spoken word & comedy | novelty,lesen
Children’s music | Children’s music | kids dance party
Rock | Latin rock | latin alternative,latinx alternative,chilean rock,mexican rock,uruguayan rock,peruvian rock,colombian rock,argentine alternative rock,rock argentino,rock nacional,rock en espanol,manguebeat
Rock | Alternative & indie rock | permanent wave,nu gaze,c86,bubblegrunge,ostrock,progressive alternative,palm desert scene,indie psych-rock,neo-psychedelia,new weird america
Rock | Classic & hard rock | british invasion,mellow gold,beatlesque,merseybeat,jam band,roots rock,jovem guarda
Rock | Progressive & psychedelic | neo-progressive,prog,psych,art rock,zolo
Pop | Alternative & indie pop | alt z,lilith,small room,indiecoustica,metropopolis,escape room,shibuya-kei,etherpop,neo mellow,art pop,baroque pop,chamber pop,alternative pop
Pop | Dance & synth-pop | argentine telepop,alternative dance,new rave,bubblegum dance,neue deutsche welle,electroclash,chillwave,hi-nrg
Pop | Pop | boy band,girl group,afropop,j-poprock,easy listening,lounge,italian lounge,partyschlager,iskelma,austropop,nederpop
Folk & traditional | South American folk | cantautor,folclore salteno,folclore jujeno,folklore nuevo argentino,musica popular uruguaya,chamame,cuatro venezolano,canto popular,folclor afrocolombiano,musica afroperuana,musica llanera,musica ayacuchana,musica mapuche
Folk & traditional | Folk & songwriters | stomp and holler,liedermacher,ectofolk,american primitive,world fusion,indie folk,novos cantautores,nova canco
Folk & traditional | Brazilian popular music | nova musica paulista,nova musica pernambucana,nova musica carioca,musica popular mineira,musica paraibana,musica alagoana,musica potiguar,musica sergipana,afrofuturismo brasileiro
Folk & traditional | Samba & choro | partido alto
Folk & traditional | Caribbean & tropical | tropical,rumba,cuban rumba,musica tradicional cubana,champeta,afro-cuban traditional,punta
Folk & traditional | Regional Mexican | nuevo regional mexicano
Folk & traditional | European traditions | volksmusik,zillertal,rebetiko,laiko,scottish fiddle,irish neo-traditional,jig and reel,balkan brass
Folk & traditional | African traditions | wassoulou,kizomba
Folk & traditional | South Asian traditions | bhangra
Folk & traditional | Folk dance | belly dance,ballroom,cuarteto,murga
Folk & traditional | Bluegrass & old-time | bluegrass,jamgrass,string band,old-time,old time
Tango | Tango & milonga | orquesta tipica
Hip-hop | Hip-hop & rap | jazz rap,jazz boom bap,chillhop,lo-fi beats,miami bass,bboy,popping,nederhop
Electronic | Bass & breakbeat | wonky,broken beat,jazzy dnb,sambass,bassline,drumfunk,jump up,future bass,uk funky,chillstep,filthstep
Electronic | House & techno | microhouse,new french touch,big room,melbourne bounce,tekk
Electronic | Club & electronic | livetronica,aussietronica,german dance,australian dance,uk dance,italo dance,darksynth,psytrance,latintronica,electro swing,dark clubbing,vapor twitch,rave,rawstyle,chiptune,hardcore techno
Electronic | Ambient & experimental | new isolationism,fourth world,chill out
Country | Country | western swing,bakersfield sound,cosmic american
Classical | Romantic | german romanticism,italian romanticism,romanticism
Classical | Orchestral & chamber | neoclassicism,modern cello
Classical | Opera & vocal | choir
Soul, R&B & funk | R&B & soul | new jack swing,urban contemporary,souldies
Soul, R&B & funk | Funk & grooves | latin afrobeat
Punk & metal | Punk & hardcore | protopunk,riot grrrl,brazilian hardcore,chilean hardcore,argentine hardcore,orgcore,metallic hardcore
Latin urban | Reggaeton & dembow | urbano espanol
Spoken & novelty | Spoken word & comedy | comic,kabarett,parody
Soundtrack & stage | Screen & game scores | movie tunes,hollywood,filmi,modern bollywood,japanese vgm,anime score
Children’s music | Children’s music | musica para ninos,cancion infantil mexicana,kinderchor
Rock | Latin rock | rock en espanol,latin rock,rock latino,rock nacional,rock argentino,argentine rock,rock gaucho,rock uruguayo,rock andaluz,rock catala,rock alternativo espanol,rock alternativo brasileiro,rock alternativo mexicano,rock alternativo argentino,rock urbano espanol,rock tico,rock peruano,rock chileno,rock baiano,rock catracho,rock chapin,rock colombiano,rock en asturiano,rock en galego,rock en catalan,rock nacional brasileiro,rock nacional femenino,rock and roll mexicano
Tango | Contemporary tango | tango nuevo,nuevo tango,electrotango,neotango
Tango | Tango & milonga | tango,milonga
Jazz | Afro-Latin & Brazilian jazz | latin jazz,afro-cuban jazz,afro cuban jazz,brazilian jazz,jazz cubano,afro cuban percussion,samba-jazz,samba jazz,tango jazz
Jazz | Fusion & jazz funk | jazz fusion,fusion jazz,jazz funk,jazz-funk,jazz rock,jazz-rock,soul jazz,jazztronica,acid jazz,nu jazz,nujazz,jazztronica,jazz metal,japanese jazz fusion,japanese jazztronica
Jazz | Bebop & post-bop | bop,bebop,hard bop,post-bop,post bop,straight-ahead jazz,modern hard bop
Jazz | Avant-garde & free jazz | free jazz,free improvisation,avant-garde jazz,spiritual jazz,experimental jazz,ecm-style jazz
Jazz | Swing & early jazz | swing,big band,dixieland,ragtime,stride,hot jazz,gypsy jazz,manouche
Jazz | Cool & modal jazz | cool jazz,modal jazz,west coast jazz
Jazz | Vocal jazz & standards | vocal jazz,jazz vocals,jazz vocalists,torch song,standards,adult standards,jazz pop
Jazz | Contemporary jazz | smooth jazz,contemporary jazz,modern jazz,progressive jazz
Jazz | Jazz | jazz,jazzy,blue note
Classical | Orchestral & chamber | orchestral,chamber orchestra,orchestra,symphonic,classical piano,classical violin,classical cello,string quartet,piano quartet,chamber music,concert band,wind ensemble,brass ensemble,woodwind quintet,early modern classical,contemporary classical,neoclassical,post-minimalism,minimalism,serialism,impressionism
Classical | Opera & vocal | opera,operatic,classical soprano,classical tenor,classical mezzo,classical bass,classical baritone,choral,classical voice,motet,gregorian chant
Classical | Early music & Baroque | baroque,renaissance,early music,medieval,ars subtilior,historically informed performance
Classical | Romantic | romantic era,late romantic,early romantic,post-romantic
Classical | Classical | classical,classicisme,harpsichord
Soundtrack & stage | Theatre & musicals | broadway,show tunes,musical theatre,musical theater,stage musical,west end
Soundtrack & stage | Screen & game scores | soundtrack,film score,scorecore,cinematic,video game music,videogame,vocaloid game,game soundtrack,epicore,anime score,anime ost,production music,library music
Folk & traditional | Brazilian popular music | bossa nova,mpb,musica popular brasileira,tropicalia,tropicalismo,clube da esquina,brazilian popular music,brazilian singer-songwriter,nova mpb,velha guarda
Folk & traditional | Samba & choro | samba,choro,pagode,batucada
Folk & traditional | South American folk | chacarera,zamba,folklore argentino,folclore argentino,canto popular uruguayo,candombe,musica andina,huayno,joropo,folklore uruguayo,folklore chileno,andean,guaracha santiaguena,nueva cancion,trova,nueva trova,payada,musica puntana,cueca,cancion de autor,cancion melodica,tonada
Folk & traditional | Caribbean & tropical | salsa,son cubano,son montuno,merengue,bachata,mambo,calypso,mento,compas,zouk,soca,bolero,rumba cubana,cha cha cha,boogaloo,timba,danzon,guajira,musica tropical
Folk & traditional | Cumbia & vallenato | cumbia,vallenato,chicha
Folk & traditional | Brazilian regional styles | forro,axe,frevo,maracatu,carimbo,baiao,sertanejo,musica gaucha,arrocha,tecnobrega
Folk & traditional | Regional Mexican | mariachi,corrido,banda sinaloense,norteno,ranchera,regional mexican,huapango,grupera,tejano,son jarocho,musica mexicana
Folk & traditional | Flamenco & Iberian | flamenco,cante,fado,sevillanas,copla,rumba catalana
Folk & traditional | African traditions | highlife,mbalax,juju,soukous,makossa,desert blues,african percussion,griot,mbira,isicathamiya,gnawa
Folk & traditional | South Asian traditions | raga,hindustani,carnatic,ghazal,qawwali,bhajan,indian classical,sitar
Folk & traditional | European traditions | celtic,irish traditional,scottish folk,nordic folk,balkan folk,klezmer,polka,bluegrass,old-time,old time
Folk & traditional | Folk & songwriters | folk,singer-songwriter,singer songwriter,traditional music,folklore,folclore,americana,anti-folk,folktronica,balfolk,acoustic guitar,world music,bailecito,huaylas
Country | Country | country,western swing,honky tonk,red dirt,nashville sound,outlaw country,alt-country
Hip-hop | Trap & drill | trap latino,latin trap,trap argentino,trap,drill,plugg,rage rap,crunk
Hip-hop | Hip-hop & rap | hip hop,hip-hop,hiphop,rap,boom bap,turntablism,grime,french hip hop,gangster rap,cloud rap,battle rap,freestyle,perreo,phonk
Reggae & ska | Dancehall & dub | dancehall,dub reggae,roots dub,dub,ragga,raggamuffin,riddim
Reggae & ska | Reggae & ska | reggae,ska,rocksteady
Latin urban | Reggaeton & dembow | reggaeton,dembow,urbano latino,musica urbana,latin urban
Soul, R&B & funk | Funk & grooves | funk,funk carioca,disco,boogie,afrobeat,afrobeats,p-funk
Soul, R&B & funk | R&B & soul | soul,r&b,rnb,rhythm and blues,motown,new jack swing,doo wop,doo-wop,quiet storm,neo-soul
Blues | Blues | blues,boogie-woogie,boogie woogie
Punk & metal | Metal | metal,deathcore,metalcore,grindcore,djent,dub metal,blackgaze,nwobhm,sludge,thrash,stoner doom,crossover thrash
Punk & metal | Punk & hardcore | punk,hardcore punk,post-hardcore,emo,emocore,screamo,oi,straight edge,powerviolence,psychobilly,horrorpunk
Electronic | House & techno | house,techno,acid house,detroit techno,vogue,amapiano,gqom,uk garage,garage house
Electronic | Bass & breakbeat | drum and bass,drum & bass,dnb,dubstep,breakbeat,breaks,jungle,footwork,grime,bass music,brostep,breakcore,neurofunk,big beat,uk bass
Electronic | Ambient & experimental | ambient,drone,idm,glitch,vaporwave,musique concrete,field recording,downtempo,trip hop,trip-hop,illbient,lowercase,berlin school
Electronic | Club & electronic | electronic,electro,electronica,tech house,trance,edm,hardstyle,synthwave,retrowave,dance music,eurodance,progressive breaks,edm trap,moombahton,indietronica,complextro,hands up,witch house,ebm,industrial,aggrotech,speedcore,hardcore techno,hard dance
Rock | Progressive & psychedelic | progressive rock,prog rock,psychedelic rock,psychedelia,neo-psychedelic,krautrock,space rock,art rock,canterbury scene,zeuhl,psychedelic,psicodelia
Rock | Alternative & indie rock | alternative rock,indie rock,modern rock,alt rock,college rock,grunge,post-grunge,shoegaze,post-rock,post rock,math rock,noise rock,no wave,madchester,garage rock,neo-psychedelia,britpop,rock alternativo
Rock | Classic & hard rock | classic rock,album rock,hard rock,blues rock,glam rock,soft rock,heartland rock,southern rock,yacht rock,arena rock,aor,rockabilly,rock and roll,rock-and-roll,melodic hard rock
Rock | Rock | rock,rockism,rock nacional
Pop | Latin pop | latin pop,pop latino,pop argentino,pop espanol,pop chileno,pop uruguayo,pop mexicano,pop flamenco,pop en espanol,pop nacional,pop romantico,balada,latin arena pop
Pop | Alternative & indie pop | indie pop,art pop,chamber pop,hyperpop,bedroom pop,dream pop,alt pop,noise pop,sophisti-pop,indie folk pop,baroque pop,indie,alt z
Pop | Dance & synth-pop | synth-pop,synthpop,dance pop,electropop,electro-pop,new wave,new romantic,dance-pop,europop,disco pop,italo disco
Pop | Pop | pop,popular music,schlager,chanson,k-pop,j-pop,c-pop,cantopop,mandopop,popwave
Devotional | Gospel & worship | gospel,worship,ccm,christian music,christian alternative,praise,canto religioso
Spoken & novelty | Spoken word & comedy | spoken word,poetry,comedy,humor,humour,audiobook,cuento infantil,stand-up
Children’s music | Children’s music | children's music,children's,kindermusik,musica infantil,lullaby
Unclassified | Instrument or performance technique | electric bass,fingerstyle,bandoneon,violao,banjo,hangpan,mandolin,guitarra argentina,shred,double drumming,a cappella,harp,brass band,hammered dulcimer,cello,smooth saxophone,violin,hammond organ,polyphony,sanfona,shakuhachi,sarod,charango,contrabass,oud,steel guitar,bansuri,viola caipira,ukulele,mallet,bandolim,lute,accordeon,clawhammer banjo,washboard,brazilian percussion,panpipe,hurdy-gurdy,synthesizer,one-person band,supergroup,street band
Unclassified | Place or broad scene | world,musica portuguesa contemporanea,musica catalana,hawaiian,musica andorra,musica canaria,musica catarinense,finlandssvenska musik,musica juiz-forana,australian indigenous,native american,musica brasiliense,xhosa,musica aragonesa,musica costarricense,canadian latin,musica caririense,liechtenstein,musica menorquina,afrikaans,musica baiana,musica sarda,musica santomense,musica hondurena,musica valenciana,musica yucateca
Unclassified | Mood or listening context | melancholia,background piano,focus beats,guidance,language,atmosphere,background music,backing track,calming instrumental,focus,christmas instrumental,coverchill,acoustic chill,relaxative,chill guitar,sleep,piano cover,shamanic,world chill,guided meditation,meditation,432hz,motivation,birdsong
Unclassified | Media or theme | otacore,cyberpunk,anime latino,eurovision,anime,minecraft,speedrun,disney,talent show,theme,wrestling,cartoon,pokemon,old west,christian relaxative,steampunk,victorian britain,kolsche karneval,oktoberfest,glee club,lds youth
Unclassified | Cross-genre descriptor | afrofuturism,experimental,microtonal,avant-garde,women's music,outsider,musical advocacy,lo-fi,abstract,antideutsche,oratory

"""
ALIASES = {
    "hiphop": "Hip-hop", "hip hop": "Hip-hop", "hip-hop": "Hip-hop",
    "drum & bass": "Drum and bass", "dnb": "Drum and bass",
    "mpb": "MPB", "musica popular brasileira": "MPB",
    "rnb": "R&B", "rhythm and blues": "R&B", "r&b": "R&B",
    "rock argentino": "Argentine rock", "argentine rock": "Argentine rock",
    "reggaeton": "Reggaetón", "rock en espanol": "Rock en español",
    "chamame": "Chamamé", "choro": "Choro", "musica popular uruguaya": "Música popular uruguaya",
    "folclore salteno": "Folclore salteño", "musica andina": "Música andina",
    "rock uruguayo": "Uruguayan rock", "uruguayan rock": "Uruguayan rock",
    "chilean rock": "Chilean rock", "rock chileno": "Chilean rock",
    "orquesta tipica": "Orquesta típica", "tango nuevo": "Nuevo tango", "nuevo tango": "Nuevo tango",
    "rock alternativo argentino": "Argentine alternative rock",
    "pop espanol": "Spanish pop", "pop argentino": "Argentine pop",
    "synth-pop": "Synth-pop", "synthpop": "Synth-pop", "synth pop": "Synth-pop",
    "post bop": "Post-bop", "post-bop": "Post-bop", "bossa nova": "Bossa nova",
}
ACRONYMS = {"edm", "mpb", "uk", "us", "idm", "r&b", "ebm", "nwobhm", "ccm", "aor", "nwoahm"}


def normalize(tag):
    nfkd = unicodedata.normalize("NFKD", tag.strip().casefold())
    return re.sub(r"\s+", " ", "".join(c for c in nfkd if not unicodedata.combining(c)).replace("’", "'"))


def prepare_rules():
    rules = []
    for line in RULE_TEXT.strip().splitlines():
        coarse, fine, phrases = (part.strip() for part in line.split("|"))
        items = [normalize(item) for item in phrases.split(",")]
        pattern = r"(?<!\w)(?:" + "|".join(re.escape(item) for item in sorted(items, key=len, reverse=True)) + r")(?!\w)"
        rules.append((coarse, fine, re.compile(pattern)))
    return rules


RULES = prepare_rules()
# Standalone descriptors must not override specific regional genres.
EXACT_DESCRIPTORS = {
    "latin": "Place or broad scene",
    "world": "Place or broad scene",
    "spiritual": "Cross-genre descriptor",
}


def classify(tag):
    key = normalize(tag)
    label = ALIASES.get(key, tag.strip()[:1].upper() + tag.strip()[1:])
    label = " ".join(word.upper() if word.casefold() in ACRONYMS else word for word in label.split())
    if key in EXACT_DESCRIPTORS:
        return {"coarse": "Unclassified", "fine": EXACT_DESCRIPTORS[key], "very_fine": label,
                "method": "descriptive source tag", "matched_phrase": key}
    best = None
    for coarse, fine, pattern in RULES:
        for hit in pattern.finditer(key):
            phrase = hit.group()
            if coarse == "Unclassified" and phrase != key:
                continue
            rank = (phrase == key, len(phrase.split()), len(phrase))
            if best is None or rank > best[0]:
                best = rank, coarse, fine, phrase
    if best:
        _, coarse, fine, phrase = best
        if normalize(label) in {normalize(coarse), normalize(fine)}:
            label += " (broadly)"
        if normalize(fine) == normalize(coarse):
            fine += " (broadly)"
        return {"coarse": coarse, "fine": fine, "very_fine": label,
                "method": "descriptive source tag" if coarse == "Unclassified" else "curated rule",
                "matched_phrase": phrase}
    return {"coarse": "Unclassified", "fine": "Unresolved tag", "very_fine": label,
            "method": "retained source tag", "matched_phrase": None}


def build(tags):
    return {
        "title": "Listening Atlas genre nomenclature",
        "version": VERSION,
        "sources": [
            {"level": "artist", "title": "Spotify Dataset 1921–2020, 600k+ tracks",
             "url": "https://www.kaggle.com/datasets/yamaerenay/spotify-dataset-19212020-600k-tracks"},
            {"level": "artist (supplement)", "title": "550k Spotify Songs, Audio, Lyrics and Genres",
             "url": "https://www.kaggle.com/datasets/serkantysz/550k-spotify-songs-audio-lyrics-and-genres"},
            {"level": "track (supplement)", "title": "Spotify 1 Million Tracks",
             "url": "https://www.kaggle.com/datasets/amitanshjoshi/spotify-1million-tracks"},
        ],
        "policy": {
            "levels": ["coarse", "fine", "very_fine"],
            "hierarchy": "Musical families, then styles, then normalized source tags. Regional distinctions survive in the style or source tag.",
            "mapping": "Each source tag has one path. Use the most specific curated phrase, breaking ties by rule order.",
            "unmapped": "Instrument, mood, geography and context labels alone do not identify a musical family. Retain them under Unclassified with their descriptor type. Retain unrecognized tags under Unclassified / Unresolved tag. Listening without tags is shown separately as Unknown.",
            "labels": "A fine or very fine genre that repeats an ancestor’s name is labeled (broadly). Source tags keep their original spelling.",
            "top_series": "Automatic selection skips missing, unclassified and generic tags. Classified (broadly) labels participate in the same ranking as other musical genres. All paths remain available in manual selection and totals.",
            "allocation": "Split each play equally among distinct genre paths before rolling up to fine or coarse levels.",
        },
        "mappings": {tag: classify(tag) for tag in sorted(set(tags), key=lambda tag: (normalize(tag), tag)) if tag.strip()},
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tags", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    output = build(json.loads(args.tags.read_text()))
    args.destination.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n")
