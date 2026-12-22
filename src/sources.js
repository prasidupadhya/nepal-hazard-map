// Every source, method and tool behind the site: the one list the Sources page is built from.
// `terms` is the publisher's licence or required notice; `feed` ties a source to a dataset's age.
const PD = { en: 'Public domain', ne: 'सार्वजनिक डोमेन' };
const paper = (cite, url, use) => ({ name: { en: cite }, url, use });

export const SOURCES = [
  { id: 'daily', items: [
    { feed: ['rivers', 'rain'], name: { en: 'Department of Hydrology and Meteorology (DHM)', ne: 'जल तथा मौसम विज्ञान विभाग (DHM), नेपाल सरकार' }, url: 'https://www.dhm.gov.np/',
      use: { en: 'River levels, warning levels and rainfall.', ne: 'नदीको सतह, चेतावनी तह र वर्षा।' }, terms: { en: 'Rights stay with the Government of Nepal', ne: 'अधिकार नेपाल सरकारमा रहन्छ' } },
    { feed: ['quakes'], nemrc: true, name: { en: 'National Earthquake Monitoring and Research Center (NEMRC)', ne: 'राष्ट्रिय भूकम्प मापन तथा अनुसन्धान केन्द्र (NEMRC)' }, url: 'https://www.seismonepal.gov.np/',
      use: { en: 'Earthquakes in and around Nepal.', ne: 'नेपाल र वरपरका भूकम्प।' }, terms: { en: 'Rights stay with the Government of Nepal', ne: 'अधिकार नेपाल सरकारमा रहन्छ' } },
    { feed: ['quakes'], name: { en: 'U.S. Geological Survey (USGS)', ne: 'अमेरिकी भूगर्भ सर्वेक्षण (USGS)' }, url: 'https://earthquake.usgs.gov/earthquakes/search/',
      use: { en: 'Earthquakes since August 2025 that NEMRC’s feed does not have.', ne: 'सन् २०२५ अगस्टयताका, NEMRC को तथ्यांकमा नभएका भूकम्प।' }, terms: PD, termsUrl: 'https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits' },
    { feed: ['incidents'], name: { en: 'BIPAD portal, NDRRMA', ne: 'बिपद पोर्टल, NDRRMA' }, url: 'https://bipadportal.gov.np/',
      use: { en: 'Flood and lake burst reports, and the points for districts and local levels. DHM and NEMRC data also comes through its API.', ne: 'बाढी र हिमताल विस्फोट घटना, अनि जिल्ला र स्थानीय तहका बिन्दु। जल तथा मौसम विज्ञान विभाग र NEMRC को तथ्यांक पनि यसैको सार्वजनिक API बाट आउँछ।' }, terms: { en: 'Rights stay with the Government of Nepal', ne: 'अधिकार नेपाल सरकारमा रहन्छ' } },
  ] },
  { id: 'map', items: [
    { name: { en: 'Terrain Tiles, by Mapzen on AWS Open Data', ne: 'Terrain Tiles (Mapzen, AWS Open Data)' }, url: 'https://registry.opendata.aws/terrain-tiles/',
      use: { en: 'The shape and height of the land.', ne: 'जमिनको आकार र उचाइ।' }, terms: { en: 'SRTM and GMTED2010 courtesy of the U.S. Geological Survey; ETOPO1 from NOAA', ne: 'SRTM र GMTED2010: U.S. Geological Survey; ETOPO1: NOAA' }, termsUrl: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md' },
    { name: { en: 'ESA WorldCover, Sentinel-2 picture of 2021', ne: 'ESA WorldCover, Sentinel-2 तस्बिर २०२१' }, url: 'https://esa-worldcover.org/en',
      use: { en: 'The colour of the land, seen from space. Contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium.', ne: 'अन्तरिक्षबाट देखिएको जमिनको रङ। ESA WorldCover ले प्रशोधन गरेको Copernicus Sentinel तथ्यांक (२०२१) समावेश छ।' }, terms: { en: 'CC BY 4.0' }, termsUrl: 'https://creativecommons.org/licenses/by/4.0/' },
    { name: { en: 'HydroSHEDS version 1, World Wildlife Fund', ne: 'HydroSHEDS संस्करण १, World Wildlife Fund' }, url: 'https://www.hydrosheds.org/products/hydrosheds',
      use: { en: 'Which way rivers flow. Lehner et al. (2008).', ne: 'हरेक नदी कतातिर बग्छ। Lehner et al. (२००८)।' }, terms: { en: 'Licence notice', ne: 'इजाजतपत्र सूचना' }, termsUrl: 'https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf',
      // wording required by the HydroSHEDS licence; keep it exactly as published
      notice: 'Nepal Hazard Map incorporates data from the HydroSHEDS version 1 database which is © World Wildlife Fund, Inc. (2006-2022) and has been used herein under license. WWF has not evaluated the data as altered and incorporated within Nepal Hazard Map, and therefore gives no warranty regarding its accuracy, completeness, currency or suitability for any particular purpose. Portions of the HydroSHEDS v1 database incorporate data which are the intellectual property rights of © USGS (2006-2008), NASA (2000-2005), ESRI (1992-1998), CIAT (2004-2006), UNEP-WCMC (1993), WWF (2004), Commonwealth of Australia (2007), and Her Royal Majesty and the British Crown and are used under license. The HydroSHEDS v1 database and more information are available at https://www.hydrosheds.org.' },
    { name: { en: 'Survey Department, Government of Nepal', ne: 'नापी विभाग, नेपाल सरकार' }, url: 'https://opendatanepal.com/dataset/new-political-and-administrative-boundaries-shapefile-of-nepal',
      use: { en: 'Nepal’s official outline with Limpiyadhura, Kalapani and Lipulekh, via Open Data Nepal.', ne: 'लिम्पियाधुरा, कालापानी र लिपुलेकसहितको नेपालको आधिकारिक सिमाना, Open Data Nepal मार्फत।' }, terms: { en: 'CC BY-SA 4.0' }, termsUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' },
    { name: { en: 'Constitution of Nepal, Schedule 4', ne: 'नेपालको संविधान, अनुसूची ४' }, url: 'https://lawcommission.gov.np/', use: { en: 'The names of the 77 districts, as published by the Nepal Law Commission.', ne: '७७ जिल्लाका नाम, नेपाल कानून आयोगले प्रकाशित गरेअनुसार।' } },
  ] },
  { id: 'lakes', items: [
    { name: { en: 'ICIMOD (2020), Inventory of glacial lakes and identification of potentially dangerous glacial lakes' }, url: 'https://doi.org/10.53055/ICIMOD.773', use: { en: 'The 47 potentially dangerous lakes, their danger rank and place (Table 5.6).', ne: '४७ सम्भावित खतरनाक हिमताल, तिनको खतराको श्रेणी र स्थान (तालिका ५.६)।' } },
    { name: { en: 'ICIMOD (2011), Glacial lakes and glacial lake outburst floods in Nepal' }, url: 'https://doi.org/10.53055/ICIMOD.543', use: { en: 'Surveyed volumes of Tsho Rolpa, Imja Tsho and Thulagi (Table 7.1).', ne: 'Tsho Rolpa, Imja र Thulagi को सर्वेक्षण गरिएको आयतन (तालिका ७.१)।' } },
    { name: { en: 'Copernicus Sentinel-2, European Space Agency', ne: 'Copernicus Sentinel-2, युरोपेली अन्तरिक्ष एजेन्सी' }, url: 'https://dataspace.copernicus.eu/', use: { en: 'Satellite images that measure each lake’s water area, through Element 84’s Earth Search.', ne: 'हरेक हिमतालको पानीको क्षेत्रफल नाप्न प्रयोग गरिएका स्याटेलाइट तस्बिर, Element 84 को Earth Search मार्फत।' }, terms: { en: 'Contains modified Copernicus Sentinel data 2023–2025', ne: 'परिमार्जित Copernicus Sentinel तथ्यांक २०२३–२०२५ समावेश' }, termsUrl: 'https://element84.com/earth-search/' },
  ] },
  { id: 'methods', items: [
    paper('Huggel, Kääb, Haeberli, Teysseire & Paul (2002), Canadian Geotechnical Journal 39', 'https://doi.org/10.1139/t01-099', { en: 'Lake volume from its area, and the upper peak flow of a burst.', ne: 'क्षेत्रफलबाट तालको आयतन, र विस्फोटको माथिल्लो उच्चतम बहाव।' }),
    paper('Evans (1986), Canadian Geotechnical Journal 23', 'https://doi.org/10.1139/t86-053', { en: 'The second estimate of peak flow.', ne: 'उच्चतम बहावको दोस्रो अनुमान।' }),
    paper('Atkinson & Wald (2007), Seismological Research Letters 78', 'https://doi.org/10.1785/gssrl.78.3.362', { en: 'How strong the shaking is at a distance.', ne: 'भूकम्पले निश्चित दूरीमा कति बलियो हल्लाउँछ।' }),
    paper('Wells & Coppersmith (1994), Bulletin of the Seismological Society of America 84', 'https://doi.org/10.1785/BSSA0840040974', { en: 'How long the fault breaks at each magnitude.', ne: 'हरेक म्याग्निच्युडमा फल्ट कति लामो फुट्छ।' }),
  ] },
  { id: 'tools', items: [
    { name: { en: 'three.js' }, url: 'https://threejs.org/', use: { en: 'Draws the 3D map.', ne: '३D नक्सा बनाउँछ।' }, terms: { en: 'MIT' } },
    { name: { en: 'Mona Sans, by GitHub' }, url: 'https://github.com/github/mona-sans', use: { en: 'The English typeface, trimmed and renamed Hazard Sans, as its licence asks.', ne: 'अङ्ग्रेजी अक्षर। चाहिने अक्षर मात्र राखी इजाजतपत्रअनुसार नाम Hazard Sans राखिएको।' }, terms: { en: 'SIL Open Font License 1.1' } },
    { name: { en: 'Anek Devanagari, by Ek Type' }, url: 'https://github.com/EkType/Anek', use: { en: 'The Nepali typeface.', ne: 'नेपाली अक्षर।' }, terms: { en: 'SIL Open Font License 1.1' } },
    { name: { en: 'Vite' }, url: 'https://vite.dev/', use: { en: 'Builds the site.', ne: 'साइट निर्माण गर्छ।' }, terms: { en: 'MIT' } },
  ] },
  { id: 'users', items: [
    { name: { en: 'GitHub’s Eye View, by JohnnyTheTank' }, url: 'https://johnnythetank.github.io/githubs-eye-view/#layers=nepal-rain-gauges,nepal-river-levels', use: { en: 'A globe of open data that shows the rain and river readings collected here.', ne: 'खुला तथ्यांकको ग्लोब, जसले यहाँ सङ्कलित वर्षा र नदीको तथ्यांक देखाउँछ।' }, terms: { en: 'Source code', ne: 'स्रोत कोड' }, termsUrl: 'https://github.com/JohnnyTheTank/githubs-eye-view' },
  ] },
];
