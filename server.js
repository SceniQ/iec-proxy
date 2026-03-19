require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cloudscraper = require('cloudscraper');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3001;
const BASE_URL = process.env.IEC_API_URL;
const USERNAME = process.env.IEC_API_USERNAME;
const PASSWORD = process.env.IEC_API_PASSWORD;

let accessToken = null;
let tokenExpiry = 0;

const scraper = cloudscraper.defaults({
  agentOptions: { ciphers: 'ECDHE-RSA-AES128-GCM-SHA256' },
});

async function getAccessToken() {
  if (accessToken && Date.now() < tokenExpiry) return accessToken;

  console.log('Requesting IEC token via CloudScraper...');
  const response = await scraper.post({
    uri: `${BASE_URL}/token`,
    form: { grant_type: 'password', username: USERNAME, password: PASSWORD },
    json: true,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
  });

  accessToken = response.access_token;
  tokenExpiry = Date.now() + (response.expires_in - 300) * 1000;
  console.log('IEC token acquired successfully');
  return accessToken;
}

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.post('/api/verify', async (req, res) => {
  try {
    const { id_number } = req.body;
    if (!id_number || typeof id_number !== 'string' || id_number.length !== 13) {
      return res.status(400).json({ error: 'Valid 13-digit ID number required' });
    }

    const token = await getAccessToken();
    try {
      const response = await scraper.get({
        uri: `${BASE_URL}/api/Voters/IDNumber/${id_number}`,
        json: true,
        headers: { Authorization: `Bearer ${token}` },
      });

      const station = response.VotingStation || {};
      const delim = station.Delimitation || {};
      const loc = station.Location || {};

      return res.json({
        id_number,
        is_registered: response.bRegistered ?? false,
        voter_status: response.VoterStatus ?? 'Unknown',
        iec_voter_id: String(response.VoterId ?? ''),
        voting_station_name: station.Name ?? null,
        vd_number: String(delim.VDNumber ?? loc.VDNumber ?? ''),
        province: delim.Province ?? loc.Province ?? null,
        province_iec_id: delim.ProvinceID ?? loc.ProvinceID ?? null,
        municipality: delim.Municipality ?? loc.Municipality ?? null,
        municipality_iec_id: delim.MunicipalityID ?? loc.MunicipalityID ?? null,
        ward_id: String(delim.WardID ?? loc.WardID ?? ''),
        latitude: loc.Latitude ?? null,
        longitude: loc.Longitude ?? null,
        town: loc.Town ?? null,
        suburb: loc.Suburb ?? null,
        street: loc.Street ?? null,
        voting_district: loc.VotingDistrict ?? null,
        vd_address: loc.VDAddress ?? null,
        raw_data: response,
      });
    } catch (err) {
      if (err.statusCode === 404) {
        return res.json({ id_number, is_registered: false, voter_status: 'Not Registered' });
      }
      throw err;
    }
  } catch (error) {
    console.error('IEC verification error:', error.message || error);
    res.status(500).json({ error: error.message || 'Unknown error', verification_pending: true });
  }
});

app.get('/api/delimitation', async (req, res) => {
  try {
    const { lat, lng } = req.query;
    const token = await getAccessToken();
    const response = await scraper.get({
      uri: `${BASE_URL}/api/v1/Delimitation`,
      qs: { Latitude: lat, Longitude: lng },
      json: true,
      headers: { Authorization: `Bearer ${token}` },
    });
    res.json(response);
  } catch (error) {
    console.error('Delimitation error:', error.message || error);
    res.status(500).json({ error: error.message || 'Unknown error' });
  }
});

app.listen(PORT, () => console.log(`IEC CloudScraper Proxy running on port ${PORT}`));
